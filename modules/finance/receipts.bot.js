const { Composer, Markup } = require('telegraf');
const axios = require('axios');
const ai = require('./finance.ai'); 
const db = require('../../db');

const bot = new Composer();

// 🔥 УЛУЧШЕННАЯ ФУНКЦИЯ ЭКРАНИРОВАНИЯ
// Теперь она превращает все спецсимволы в безопасные
const escape = (text) => {
    if (!text) return '';
    // Экранируем: _ * [ ] ( ) ~ ` > # + - = | { } . !
    return text.toString().replace(/[_*[\]()~`>#+\-=|{}.!]/g, '\\$&');
};

// Исправленная функция предпросмотра
async function sendReceiptPreview(ctx) {
    const temp = ctx.session.temp_receipt;
    if (!temp) return ctx.reply('⚠️ Ошибка сессии. Попробуйте снова.');

    const data = temp.data;
    const displayName = temp.brandName || data.shop.name;
    const diff = Math.abs(data.meta.total_receipt - data.meta.total_calculated);
    const statusIcon = diff < 5 ? '✅' : '⚠️';
    
    // 🔥 ИСПРАВЛЕНИЕ: Экранируем даже жестко прописанные символы
    // Было: 🏪 ${escape(displayName)}
    // Стало: экранируем весь текст вокруг переменных тоже, где есть спецсимволы
    
    let preview = `🧾 *Предпросмотр чека*\n🏪 ${escape(displayName)}\n`;
    
    // Вот здесь была ошибка с '('
    if (temp.brandName && temp.brandName !== data.shop.name) {
        // Мы вручную добавляем \\ перед скобками
        preview += `_\\(по чеку: ${escape(data.shop.name)}\\)_\n`;
    }
    
    preview += `📅 ${escape(data.date)}\n`;
    preview += `💰 Итого: *${escape(data.meta.total_receipt)}*\n🧮 Расчет: *${escape(data.meta.total_calculated)}* ${statusIcon}\n\n`;
    
    data.items.forEach((item, i) => {
        // Точку после цифры тоже нужно экранировать: `${i+1}\\.`
        preview += `${i+1}\\. ${escape(item.name)} — ${escape(item.sum)}\n   └ _${escape(item.category)}_\n`;
    });

    preview += `\n_Записать эти данные в базу?_`;

    const buttons = Markup.inlineKeyboard([
        [Markup.button.callback('💾 Записать в БД', 'receipt_save_confirm')],
        [Markup.button.callback('❌ Отмена', 'receipt_save_cancel')]
    ]);

    try {
        if (ctx.callbackQuery) {
            await ctx.editMessageText(preview, { parse_mode: 'MarkdownV2', ...buttons });
        } else {
            await ctx.replyWithMarkdownV2(preview, buttons);
        }
    } catch (e) {
        console.error('Markdown Error:', e);
        // Если все равно упало — отправляем чистый текст без форматирования, чтобы не терять чек
        ctx.reply('⚠️ Форматирование не прошло, но вот данные:\n\n' + preview.replace(/\\/g, ''));
    }
}

async function safeEditStatus(ctx, msg, text, extra = {}) {
    try {
        await ctx.telegram.editMessageText(ctx.chat.id, msg.message_id, null, text, extra);
    } catch (e) {
        if (String(e?.description || e?.message || '').includes('message is not modified')) return;
        await ctx.reply(text, extra).catch(() => {});
    }
}

function buildReceiptFailureMessage(result) {
    const type = result?.errorType || 'api_error';
    const status = result?.status;
    let text = '';

    if (type === 'api_overloaded') {
        text = `⚠️ Проблема на стороне Gemini API (код ${status || 503}: сервис перегружен).\nФото в порядке — модель временно не отвечает.\n\nПодожди пару секунд и нажми «Повторить» или отправь чек позже.`;
    } else if (type === 'api_timeout') {
        text = `⏱ Сервер Gemini не ответил вовремя (таймаут).\n\nПопробуй нажать «Повторить» или отправить фото чуть позже.`;
    } else if (type === 'bad_photo') {
        text = `📷 Gemini API ответил, но не смог разобрать чек на этом фото (нечёткий текст, обрезан край или это не чек).\n\nОтправь более чёткое фото или попробуй ещё раз.`;
    } else {
        text = `⚠️ Ошибка Gemini API${status ? ` (код ${status})` : ''}: не удалось обработать запрос.\n\nДело не в фото — попробуй повторить чуть позже.`;
    }

    const buttons = Markup.inlineKeyboard([
        [Markup.button.callback('🔄 Повторить распознавание', 'receipt_retry')],
        [Markup.button.callback('❌ Отмена', 'receipt_retry_cancel')]
    ]);

    return { text, buttons };
}

async function processReceiptPhoto(ctx, fileId, statusMsg) {
    const fileLink = await ctx.telegram.getFileLink(fileId);
    const response = await axios.get(fileLink.href, {
        responseType: 'arraybuffer',
        timeout: 15000
    });
    const buffer = Buffer.from(response.data);
    const hrefLower = String(fileLink.href || '').toLowerCase();
    const mimeType = hrefLower.endsWith('.png')
        ? 'image/png'
        : (hrefLower.endsWith('.webp') ? 'image/webp' : 'image/jpeg');

    const userCategories = await db.getUserCategories(ctx.from.id, 'expense');
    await safeEditStatus(ctx, statusMsg, '🧠 Анализирую товары...');

    const result = await ai.parseReceipt(buffer, userCategories, mimeType);
    if (!result || !result.ok) {
        ctx.session.retry_receipt = { fileId, ts: Date.now() };
        delete ctx.session.temp_receipt;
        ctx.session.awaiting_shop_name = false;

        const { text, buttons } = buildReceiptFailureMessage(result);
        await safeEditStatus(ctx, statusMsg, text, buttons);
        return;
    }

    delete ctx.session.retry_receipt;
    const data = result.data;
    ctx.session.temp_receipt = { data, photo_file_id: fileId };
    await ctx.telegram.deleteMessage(ctx.chat.id, statusMsg.message_id).catch(() => {});

    // Проверка магазина
    const rawName = data.shop.name;

    let aliasRow = null;
    try {
        const rows = await db.dbAll('SELECT brand_name FROM shop_aliases WHERE raw_name = ? AND user_id = ?', [rawName, ctx.from.id]);
        aliasRow = rows[0];
    } catch (e) {
        console.error('DB Alias Error:', e);
    }

    if (aliasRow) {
        ctx.session.temp_receipt.brandName = aliasRow.brand_name;
        await sendReceiptPreview(ctx);
    } else {
        ctx.session.awaiting_shop_name = true;

        await ctx.reply(
            `🧐 Я впервые вижу магазин: *"${escape(rawName)}"* \n\nКак называть его в отчетах? \\(Например: *Магнум*\\)\n\n_Напиши название или нажми кнопку, чтобы оставить как есть\\._`,
            {
                parse_mode: 'MarkdownV2',
                ...Markup.inlineKeyboard([
                    Markup.button.callback('Оставить оригинальное', 'shop_alias_skip')
                ])
            }
        );
    }
}

// 1. Обработка ФОТО
bot.on('photo', async (ctx) => {
    let statusMsg = null;
    try {
        statusMsg = await ctx.reply('👀 Смотрю на чек...');
        const photo = ctx.message.photo.pop();
        await processReceiptPhoto(ctx, photo.file_id, statusMsg);
    } catch (e) {
        console.error('Receipt photo handler error:', e);
        const isTimeout = e?.code === 'ECONNABORTED' || e?.code === 'ETIMEDOUT';
        const errText = isTimeout
            ? '⏱ Не удалось скачать фото от Telegram (таймаут). Отправь фото ещё раз.'
            : `⚠️ Ошибка обработки чека: ${e.message}. Отправь фото ещё раз.`;
        if (statusMsg) {
            await safeEditStatus(ctx, statusMsg, errText);
        } else {
            await ctx.reply(errText).catch(() => {});
        }
    }
});

bot.action('receipt_retry', async (ctx) => {
    await ctx.answerCbQuery().catch(() => {});
    const retry = ctx.session.retry_receipt;
    if (!retry?.fileId) {
        return ctx.editMessageText('⚠️ Данные фото устарели. Отправь новое фото чека.').catch(() => {});
    }
    const statusMsg = ctx.callbackQuery.message;
    try {
        await safeEditStatus(ctx, statusMsg, '🔄 Повторно отправляю чек в ИИ...');
        await processReceiptPhoto(ctx, retry.fileId, statusMsg);
    } catch (e) {
        console.error('Receipt retry error:', e);
        await safeEditStatus(ctx, statusMsg, `⚠️ Не удалось повторить: ${e.message}. Пришли фото заново.`);
    }
});

bot.action('receipt_retry_cancel', async (ctx) => {
    delete ctx.session.retry_receipt;
    await ctx.answerCbQuery('Отменено').catch(() => {});
    await ctx.editMessageText('❌ Распознавание отменено. Можешь прислать новое фото в любой момент.').catch(() => {});
});

// 2. Обработка ТЕКСТА (Алиас)
bot.on('text', async (ctx, next) => {
    if (!ctx.session.awaiting_shop_name) return next();
    if (!ctx.session.temp_receipt?.data?.shop) {
        ctx.session.awaiting_shop_name = false;
        return next();
    }

    const newBrandName = ctx.message.text;
    const rawName = ctx.session.temp_receipt.data.shop.name;

    try {
        await db.dbRun(
            `INSERT OR REPLACE INTO shop_aliases (user_id, raw_name, brand_name) VALUES (?, ?, ?)`,
            [ctx.from.id, rawName, newBrandName]
        );

        // Экранируем имена для ответа
        ctx.replyWithMarkdownV2(`👌 Запомнил: ${escape(rawName)} = ${escape(newBrandName)}`);
        
        ctx.session.temp_receipt.brandName = newBrandName;
        ctx.session.awaiting_shop_name = false;
        
        await sendReceiptPreview(ctx);

    } catch (e) {
        ctx.reply('Ошибка сохранения алиаса: ' + e.message);
    }
});

// 3. Скип алиаса
bot.action('shop_alias_skip', async (ctx) => {
    if (!ctx.session.temp_receipt) return ctx.reply('Сессия истекла');
    ctx.session.temp_receipt.brandName = ctx.session.temp_receipt.data.shop.name;
    ctx.session.awaiting_shop_name = false;
    await ctx.answerCbQuery('Ок, оставил как есть');
    await sendReceiptPreview(ctx);
});

// 4. Сохранение
bot.action('receipt_save_confirm', async (ctx) => {
    const temp = ctx.session.temp_receipt;
    if (!temp) return ctx.editMessageText('⚠️ Данные устарели.');
    
    try {
        const receiptId = await db.createReceipt(ctx.from.id, temp.data, temp.photo_file_id);
        delete ctx.session.temp_receipt;
        
        const finalBtns = Markup.inlineKeyboard([
            [Markup.button.callback('📜 Показать детали', `receipt_show_${receiptId}`)],
            [Markup.button.callback('❌ Удалить чек', `receipt_del_${receiptId}`)]
        ]);

        // 🔥 ИСПРАВЛЕНИЕ: Добавил слэш перед #
        // Было: *Чек #${receiptId}
        // Стало: *Чек \#${receiptId}
        await ctx.editMessageText(`✅ *Чек \\#${receiptId} сохранен\\!*`, { parse_mode: 'MarkdownV2', ...finalBtns });
        
    } catch (e) {
        console.error(e); // Логируем ошибку в консоль
        ctx.reply('Ошибка: ' + e.message);
    }
});

bot.action('receipt_save_cancel', (ctx) => {
    delete ctx.session.temp_receipt;
    ctx.session.awaiting_shop_name = false;
    ctx.editMessageText('❌ Отменено');
});

bot.action(/^receipt_del_(\d+)$/, async (ctx) => {
    const id = ctx.match[1];
    await db.dbRun('DELETE FROM receipts WHERE id = ?', [id]);
    await db.dbRun('DELETE FROM transactions WHERE receipt_id = ?', [id]);
    ctx.editMessageText('🗑 Чек и транзакции удалены.');
});

bot.action(/^receipt_show_(\d+)$/, async (ctx) => {
    const id = ctx.match[1];
    const items = await db.dbAll('SELECT * FROM transactions WHERE receipt_id = ?', [id]);
    if (!items.length) return ctx.reply('Позиции не найдены.');
    
    let msg = `🧾 **Чек #${id}**\n`;
    items.forEach((t, i) => {
        msg += `${i+1}. ${t.comment} — ${t.amount}\n`;
    });
    // Тут простой текст, Markdown не обязателен, или тоже экранируйте если хотите красоты
    ctx.reply(msg); 
    ctx.answerCbQuery();
});

module.exports = bot;

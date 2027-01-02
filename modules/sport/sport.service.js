const { Markup } = require('telegraf');
const db = require('../../db');

// 3 базовых упражнения (канонические имена для годовой аналитики)
const EXERCISES = [
    { key: 'pushups', name: 'Отжимания', shortName: 'Отжим', icon: '💪', steps: [1, 5, 10], allowHang: false },
    { key: 'squats', name: 'Приседания', shortName: 'Присед', icon: '🦵', steps: [1, 5, 10], allowHang: false },
    { key: 'pullups', name: 'Подтягивания', shortName: 'Турник', icon: '🏋️', steps: [1, 5, 10], allowHang: true }
];

const EXERCISE_BY_KEY = Object.fromEntries(EXERCISES.map(e => [e.key, e]));

// Текущая дата в часовом поясе Казахстана (UTC+5)
function getLocalDateStr(offsetDays = 0) {
    const ms = Date.now() + 5 * 3600 * 1000 + offsetDays * 86400 * 1000;
    return new Date(ms).toISOString().slice(0, 10);
}

function formatRuDate(dateStr) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || ''));
    if (!m) return String(dateStr || '');
    return `${m[3]}.${m[2]}.${m[1]}`;
}

function formatShortRuDate(dateStr) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || ''));
    if (!m) return String(dateStr || '');
    return `${m[3]}.${m[2]}`;
}

function getDateLabel(dateStr) {
    const today = getLocalDateStr(0);
    const yesterday = getLocalDateStr(-1);
    if (dateStr === today) return `Сегодня (${formatRuDate(dateStr)})`;
    if (dateStr === yesterday) return `Вчера (${formatRuDate(dateStr)})`;
    return formatRuDate(dateStr);
}

function extractDaySummary(logs, isRest) {
    const find = (name) => logs.find(l => l.exercise_name === name);
    const pushups = find('Отжимания')?.count || 0;
    const squats = find('Приседания')?.count || 0;
    const pullLog = find('Подтягивания');
    const pullups = pullLog?.count || 0;
    const hangCount = pullLog?.hang_count || 0;
    const hasActivity = pushups > 0 || squats > 0 || pullups > 0 || hangCount > 0;
    return { pushups, squats, pullups, hangCount, isRest, hasActivity };
}

async function buildDayView(userId, dateStr, banner = '') {
    const { logs, events, isRest } = await db.getSportDayStats(userId, dateStr);
    const today = getLocalDateStr(0);
    const yesterday = getLocalDateStr(-1);

    const lines = [];
    if (banner) lines.push(banner, '');
    lines.push(`🏋️‍♂️ *Спорт — ${getDateLabel(dateStr)}*`);
    if (isRest) lines.push('😴 _Выходной день_');
    lines.push('');

    const rows = [];

    for (const ex of EXERCISES) {
        const log = logs.find(l => l.exercise_name === ex.name);
        const ev = events.find(e => e.exercise === ex.name);
        const count = log ? (log.count || 0) : 0;
        const hangCount = log ? (log.hang_count || 0) : 0;
        const setsCount = ev ? (ev.sets_count || 0) : 0;

        const details = [];
        if (setsCount > 0) details.push(`подх.: ${setsCount}`);
        if (ex.allowHang && hangCount > 0) details.push(`вис: ${hangCount}`);
        const suffix = details.length ? ` _(${details.join(', ')})_` : '';

        lines.push(`${ex.icon} *${ex.name}:* *${count}*${suffix}`);

        const btnRow = [];
        if (ex.allowHang) {
            btnRow.push(Markup.button.callback(`${ex.icon} +0 вис`, `sport_add_${dateStr}_${ex.key}_0`));
            ex.steps.forEach(s => {
                btnRow.push(Markup.button.callback(`+${s}`, `sport_add_${dateStr}_${ex.key}_${s}`));
            });
        } else {
            ex.steps.forEach((s, idx) => {
                const label = idx === 0 ? `${ex.icon} ${ex.shortName} +${s}` : `+${s}`;
                btnRow.push(Markup.button.callback(label, `sport_add_${dateStr}_${ex.key}_${s}`));
            });
        }
        btnRow.push(Markup.button.callback('↩️', `sport_undo_${dateStr}_${ex.key}`));
        rows.push(btnRow);
    }

    const switchBtn = dateStr === today
        ? Markup.button.callback(`📅 Вчера (${formatShortRuDate(yesterday)})`, `sport_view_${yesterday}`)
        : Markup.button.callback(`📅 Сегодня (${formatShortRuDate(today)})`, `sport_view_${today}`);

    rows.push([
        switchBtn,
        Markup.button.callback('📊 Статистика', 'sport_stats')
    ]);

    rows.push([
        Markup.button.callback(isRest ? '✅ Убрать выходной' : '😴 Выходной', `sport_rest_toggle_${dateStr}`),
        Markup.button.callback('📅 График выходных', 'sport_rest_menu')
    ]);

    return {
        text: lines.join('\n'),
        extra: {
            parse_mode: 'Markdown',
            ...Markup.inlineKeyboard(rows)
        }
    };
}

// --- ОТРИСОВКА МЕНЮ ---
async function renderMainMenu(ctx, dateStr = null, banner = '') {
    const userId = ctx.from.id;
    const targetDate = dateStr || getLocalDateStr(0);
    const { text, extra } = await buildDayView(userId, targetDate, banner);

    try {
        if (ctx.callbackQuery) {
            await ctx.editMessageText(text, extra);
        } else {
            await ctx.reply(text, extra);
        }
    } catch (e) {
        if (!String(e?.description || e?.message || '').includes('message is not modified')) {
            console.error('Sport render error:', e.message);
        }
    }
}

async function renderStats(ctx) {
    const userId = ctx.from.id;
    const today = getLocalDateStr(0);
    const yearStart = `${today.slice(0, 4)}-01-01`;
    const monthStart = `${today.slice(0, 7)}-01`;
    const weekStart = getLocalDateStr(-6);

    const [week, month, year] = await Promise.all([
        db.getSportPeriodStats(userId, weekStart, today),
        db.getSportPeriodStats(userId, monthStart, today),
        db.getSportPeriodStats(userId, yearStart, today)
    ]);

    const formatBlock = (title, stats) => {
        const getVal = (name) => stats.byExercise.find(r => r.exercise_name === name) || { total_count: 0, total_hang: 0, active_days: 0 };
        const push = getVal('Отжимания');
        const squat = getVal('Приседания');
        const pull = getVal('Подтягивания');

        return [
            `*${title}* _(активных дней: ${stats.totalDays}, подходов: ${stats.totalSets})_`,
            `💪 Отжимания: *${push.total_count}*`,
            `🦵 Приседания: *${squat.total_count}*`,
            `🏋️ Подтягивания: *${pull.total_count}*` + (pull.total_hang > 0 ? ` _(вис: ${pull.total_hang} раз)_` : '')
        ].join('\n');
    };

    const msg = [
        '📊 *Статистика тренировок*',
        '',
        formatBlock('Последние 7 дней', week),
        '',
        formatBlock(`Месяц (${today.slice(0, 7)})`, month),
        '',
        formatBlock(`Год (${today.slice(0, 4)})`, year)
    ].join('\n');

    const kb = Markup.inlineKeyboard([
        [Markup.button.callback('⬅️ К тренировке', `sport_view_${today}`)]
    ]);

    try {
        if (ctx.callbackQuery) {
            await ctx.editMessageText(msg, { parse_mode: 'Markdown', ...kb });
        } else {
            await ctx.reply(msg, { parse_mode: 'Markdown', ...kb });
        }
    } catch (e) {
        if (!String(e?.description || e?.message || '').includes('message is not modified')) {
            console.error('Sport stats error:', e.message);
        }
    }
}

// --- ОБРАБОТКА НАЖАТИЙ ---
async function handleCallback(ctx) {
    const data = ctx.callbackQuery.data;
    const userId = ctx.from.id;
    const today = getLocalDateStr(0);

    // 1. Добавление повторений или виса: sport_add_YYYY-MM-DD_key_delta
    if (data.startsWith('sport_add_')) {
        const m = /^sport_add_(\d{4}-\d{2}-\d{2})_([a-z]+)_(\d+)$/.exec(data);
        if (!m) return ctx.answerCbQuery();
        const [, dateStr, key, deltaStr] = m;
        const ex = EXERCISE_BY_KEY[key];
        if (!ex) return ctx.answerCbQuery();

        const delta = parseInt(deltaStr, 10);
        const isHang = (ex.allowHang && delta === 0) ? 1 : 0;
        const source = dateStr === today ? 'bot_today' : 'bot_yesterday';

        await db.logSportEvent(userId, dateStr, ex.name, delta, { isHang, source });
        await ctx.answerCbQuery(isHang ? 'Вис на турнике записан (+0)' : `${ex.shortName} +${delta}`);
        return renderMainMenu(ctx, dateStr);
    }

    // 2. Откат последнего подхода: sport_undo_YYYY-MM-DD_key
    if (data.startsWith('sport_undo_')) {
        const m = /^sport_undo_(\d{4}-\d{2}-\d{2})_([a-z]+)$/.exec(data);
        if (!m) return ctx.answerCbQuery();
        const [, dateStr, key] = m;
        const ex = EXERCISE_BY_KEY[key];
        if (!ex) return ctx.answerCbQuery();

        const removed = await db.undoLastSportEvent(userId, dateStr, ex.name);
        if (!removed) {
            return ctx.answerCbQuery(`За ${formatShortRuDate(dateStr)} нет подходов для отмены`);
        }
        const label = removed.is_hang ? 'отменён вис (+0)' : `отменено +${removed.delta}`;
        await ctx.answerCbQuery(`${ex.shortName}: ${label}`);
        return renderMainMenu(ctx, dateStr);
    }

    // 3. Переключение даты: sport_view_YYYY-MM-DD
    if (data.startsWith('sport_view_')) {
        const dateStr = data.replace('sport_view_', '');
        await ctx.answerCbQuery();
        return renderMainMenu(ctx, dateStr);
    }

    // 4. Быстрое переключение выходного для выбранного дня: sport_rest_toggle_YYYY-MM-DD
    if (data.startsWith('sport_rest_toggle_')) {
        const dateStr = data.replace('sport_rest_toggle_', '');
        const currentlyRest = await db.isRestDay(userId, dateStr);
        if (currentlyRest) {
            await db.removeRestDay(userId, dateStr);
            await ctx.answerCbQuery(`Выходной снят: ${formatShortRuDate(dateStr)}`);
        } else {
            await db.addRestDay(userId, dateStr, 'Выходной');
            await ctx.answerCbQuery(`Отмечен выходной: ${formatShortRuDate(dateStr)}`);
        }
        return renderMainMenu(ctx, dateStr);
    }

    // 5. Статистика
    if (data === 'sport_stats') {
        await ctx.answerCbQuery();
        return renderStats(ctx);
    }

    if (data === 'sport_refresh' || data === 'sport_back_to_main' || data === 'sport_cancel_rest') {
        await ctx.answerCbQuery('Обновлено');
        return renderMainMenu(ctx, today);
    }

    // 6. Управление выходными днями
    if (data === 'sport_rest_menu') {
        return renderRestMenu(ctx);
    }

    if (data === 'sport_add_rest') {
        if (!ctx.session) ctx.session = {};
        ctx.session.state = { step: 'AWAITING_REST_DATE' };
        await ctx.answerCbQuery();
        await ctx.reply(
            '📅 Введите дату выходного дня в формате ГГГГ-ММ-ДД (например: 2027-01-15) или выберите быстро:',
            Markup.inlineKeyboard([
                [
                    Markup.button.callback('Сегодня', 'sport_add_rest_today'),
                    Markup.button.callback('Завтра', 'sport_add_rest_tomorrow')
                ]
            ])
        );
        return;
    }

    if (data === 'sport_add_rest_today') {
        await db.addRestDay(userId, today, 'Выходной');
        await ctx.answerCbQuery(`Выходной добавлен: ${today}`);
        return renderRestMenu(ctx);
    }

    if (data === 'sport_add_rest_tomorrow') {
        const tomorrowStr = getLocalDateStr(1);
        await db.addRestDay(userId, tomorrowStr, 'Выходной');
        await ctx.answerCbQuery(`Выходной добавлен: ${tomorrowStr}`);
        return renderRestMenu(ctx);
    }

    if (data === 'sport_auto_sundays') {
        const addedCount = await db.addSundaysAsRestDays(userId, 3);
        await ctx.answerCbQuery(`Добавлено ${addedCount} воскресений как выходные`);
        return renderRestMenu(ctx);
    }

    if (data === 'sport_remove_rest') {
        const restDays = await db.getRestDays(userId);
        if (restDays.length === 0) {
            await ctx.answerCbQuery('Нет выходных для удаления');
            return renderRestMenu(ctx);
        }

        let removeMsg = '📅 Выберите выходной для удаления:\n\n';
        const removeKeyboard = [];

        restDays.slice(0, 8).forEach((day, index) => {
            removeMsg += `${index + 1}. ${day.date} — ${day.reason}\n`;
            removeKeyboard.push([Markup.button.callback(`${index + 1}. Удалить ${day.date}`, `sport_del_rest_${day.date}`)]);
        });

        removeKeyboard.push([Markup.button.callback('⬅️ Назад', 'sport_rest_menu')]);

        await ctx.editMessageText(removeMsg, { parse_mode: 'Markdown', reply_markup: { inline_keyboard: removeKeyboard } });
        await ctx.answerCbQuery();
        return;
    }

    if (data.startsWith('sport_del_rest_')) {
        const dateToDelete = data.replace('sport_del_rest_', '');
        await db.removeRestDay(userId, dateToDelete);
        await ctx.answerCbQuery(`Выходной удален: ${dateToDelete}`);
        return renderRestMenu(ctx);
    }

    await ctx.answerCbQuery();
    return renderMainMenu(ctx, today);
}

// ---- МЕНЮ УПРАВЛЕНИЯ ВЫХОДНЫМИ ----
async function renderRestMenu(ctx) {
    const userId = ctx.from.id;
    const today = getLocalDateStr(0);

    const restDays = await db.getRestDays(userId, today);
    let restDaysText = '';

    if (restDays.length === 0) {
        restDaysText = '😴 Запланированных выходных нет.';
    } else {
        restDaysText = '📅 *Запланированные выходные:*\n';
        restDays.slice(0, 10).forEach(day => {
            restDaysText += `• ${day.date} — ${day.reason}\n`;
        });
        if (restDays.length > 10) restDaysText += `... и ещё ${restDays.length - 10} дней\n`;
    }

    const msg = `${restDaysText}\n\n*Выберите действие:*`;

    const keyboard = Markup.inlineKeyboard([
        [Markup.button.callback('➕ Добавить выходной', 'sport_add_rest')],
        [Markup.button.callback('➖ Удалить выходной', 'sport_remove_rest')],
        [Markup.button.callback('📅 Авто: воскресенья', 'sport_auto_sundays')],
        [Markup.button.callback('⬅️ Назад', 'sport_back_to_main')]
    ]);

    try {
        if (ctx.callbackQuery) {
            await ctx.editMessageText(msg, { parse_mode: 'Markdown', ...keyboard });
        } else {
            await ctx.reply(msg, { parse_mode: 'Markdown', ...keyboard });
        }
    } catch (e) {
        console.error('Rest menu render error:', e.message);
    }

    if (ctx.callbackQuery) await ctx.answerCbQuery().catch(() => {});
}

// --- ОБРАБОТКА ВВОДА ДАТЫ ВЫХОДНОГО ---
async function handleRestDateInput(ctx) {
    const text = ctx.message.text.trim();
    const userId = ctx.from.id;

    const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
    if (!dateRegex.test(text)) {
        await ctx.reply('❌ Неверный формат даты. Используйте ГГГГ-ММ-ДД (например: 2027-01-15)');
        return;
    }

    try {
        await db.addRestDay(userId, text, 'Выходной');
        ctx.session.state = null;
        await ctx.reply(`✅ Выходной добавлен: ${text}`);
        return renderRestMenu(ctx);
    } catch (e) {
        console.error('Error adding rest day:', e);
        await ctx.reply('❌ Ошибка при добавлении выходного дня.');
    }
}

// --- СВОДКА ДЛЯ AI (BRIEFING) ---
async function getDailySummary(userId, dateOffset = 0) {
    const dateStr = getLocalDateStr(dateOffset);
    const { logs, isRest } = await db.getSportDayStats(userId, dateStr);
    const summary = extractDaySummary(logs, isRest);
    return {
        date: dateStr,
        ...summary
    };
}

// --- УТРЕННЕЕ ПРЕДЛОЖЕНИЕ ДОБАВИТЬ ЗА ВЧЕРА (ЕСЛИ ПУСТО) ---
async function sendYesterdayQuickPrompt(bot, userId) {
    const yesterday = getLocalDateStr(-1);
    const { logs, isRest } = await db.getSportDayStats(userId, yesterday);
    const summary = extractDaySummary(logs, isRest);

    if (summary.isRest || summary.hasActivity) return false;

    const { text, extra } = await buildDayView(
        userId,
        yesterday,
        `🌅 *За вчера (${formatShortRuDate(yesterday)}) тренировка не отмечена.*\nЕсли занимался — можно добавить прямо сейчас:`
    );
    await bot.telegram.sendMessage(userId, text, extra);
    return true;
}

// --- ВЕЧЕРНЕЕ НАПОМИНАНИЕ (ДЛЯ CRON В 20:00) ---
async function processEveningReminders(bot) {
    console.log('🏃 Проверка вечернего спорта...');
    const users = await db.dbAll('SELECT * FROM users');
    const today = getLocalDateStr(0);

    for (const user of users) {
        const modules = (user.modules || '').split(',').map(m => m.trim());
        if (!modules.includes('sport') && !modules.includes('all')) continue;

        const { logs, isRest } = await db.getSportDayStats(user.telegram_id, today);
        const summary = extractDaySummary(logs, isRest);
        if (summary.isRest || summary.hasActivity) continue;

        try {
            const { text, extra } = await buildDayView(
                user.telegram_id,
                today,
                '🔔 *Вечернее напоминание по спорту!*\nЗа сегодня пока пусто — отметь подходы или выходной:'
            );
            await bot.telegram.sendMessage(user.telegram_id, text, extra);
        } catch (e) {
            console.error(`Не удалось отправить напоминание юзеру ${user.telegram_id}:`, e.message);
        }
    }
}

module.exports = {
    renderMainMenu,
    handleCallback,
    handleRestDateInput,
    getDailySummary,
    sendYesterdayQuickPrompt,
    processEveningReminders,
    getLocalDateStr
};

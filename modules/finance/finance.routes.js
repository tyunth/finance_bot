const express = require('express');
const router = express.Router();
const db = require('../../db'); 
const exportService = require('./export.service');

const USER_MAPPING = {
    'Galina': 1047396910, 
};

router.use(async (req, res, next) => {
    if (req.userIdResolved) return next();
    try {
        if (req.user && req.user.id) {
            // 1. Сначала берем ID из сессии (это ID=2)
            let effectiveId = req.user.id;

            // 2. Ищем этого пользователя в базе, чтобы узнать его telegram_id
            // (Используем dbGet, так как db - это твой модуль базы данных)
            const userRecord = await db.dbGet('SELECT telegram_id FROM users WHERE id = ?', [req.user.id]);

            // 3. Если у пользователя привязан Telegram ID — используем его
            if (userRecord && userRecord.telegram_id) {
                effectiveId = userRecord.telegram_id;
                // console.log(`🔀 Mapping: Web User #${req.user.id} -> Telegram User #${effectiveId}`);
            }

            // 4. Сохраняем итоговый ID для всех запросов
            req.userId = effectiveId;
        }
    } catch (e) {
        console.error('⚠️ Auth Middleware Error:', e);
        // В случае ошибки базы оставляем ID как есть, чтобы не уронить запрос
        if (req.user) req.userId = req.user.id;
    }

    next();
});



// Вспомогательная функция для безопасности
const safeHandler = (fn) => async (req, res, next) => {
    try {
        await fn(req, res, next);
    } catch (e) {
        console.error('Finance API Error:', e);
        res.status(500).json({ error: e.message || 'Server Error' });
    }
};

function getLocalDateISO() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

// --- ТРАНЗАКЦИИ ---
router.get('/transactions', safeHandler(async (req, res) => {
    const rows = await db.dbAll(`
        SELECT t.*,
               r.shop_name AS receipt_shop,
               r.date AS receipt_date,
               r.total_sum AS receipt_total,
               CASE WHEN r.photo_file_id IS NOT NULL AND r.photo_file_id != '' THEN 1 ELSE 0 END AS has_receipt_photo
        FROM transactions t
        LEFT JOIN receipts r ON t.receipt_id = r.id
        WHERE t.user_id = ?
        ORDER BY t.date DESC, t.id DESC
    `, [req.userId]);
    res.json(rows);
}));

// Транзакции из будущего (например, при неверно прочитанной дате чека)
router.get('/transactions/future', safeHandler(async (req, res) => {
    const today = /^\d{4}-\d{2}-\d{2}$/.test(req.query.today || '') ? req.query.today : getLocalDateISO();
    const rows = await db.dbAll(`
        SELECT t.*,
               r.shop_name AS receipt_shop,
               r.date AS receipt_date,
               r.total_sum AS receipt_total,
               CASE WHEN r.photo_file_id IS NOT NULL AND r.photo_file_id != '' THEN 1 ELSE 0 END AS has_receipt_photo
        FROM transactions t
        LEFT JOIN receipts r ON t.receipt_id = r.id
        WHERE t.user_id = ? AND substr(t.date, 1, 10) > ?
        ORDER BY t.date ASC, t.id DESC
    `, [req.userId, today]);
    res.json(rows);
}));

router.post('/transactions/add', safeHandler(async (req, res) => {
    const data = req.body;
    const txData = {
        userId: req.userId,
        type: data.type,
        amount: parseFloat(data.amount),
        category: data.category,
        tag: data.tag || (data.type === 'income' ? 'Доход' : 'Разное'),
        comment: data.comment,
        date: data.date,
        sourceAccount: data.type === 'expense' ? 'Основной' : null,
        targetAccount: data.type === 'income' ? 'Основной' : null
    };
    await db.addTransaction(txData);
    if (data.type === 'expense' && data.comment && data.category) await db.learnKeyword(data.comment, data.category);
    res.json({ status: 'ok' });
}));

router.post('/transactions/edit', safeHandler(async (req, res) => {
    const { id, amount, category, comment, tag, type, date } = req.body;
    
    // Проверка владельца
    const tx = await db.dbGet('SELECT user_id, type, date, source_account, target_account FROM transactions WHERE id = ?', [id]);
    
    // Если транзакции нет или она чужая
    if (!tx || tx.user_id !== req.userId) {
        return res.status(403).json({ error: 'Access Denied' });
    }

    const effectiveType = (type === 'income' || type === 'expense') ? type : tx.type;
    let sourceAccount = tx.source_account;
    let targetAccount = tx.target_account;
    if (effectiveType === 'income') {
        sourceAccount = null;
        targetAccount = tx.target_account || 'Основной';
    } else if (effectiveType === 'expense') {
        sourceAccount = tx.source_account || 'Основной';
        targetAccount = null;
    }

    const existingDatePart = tx.date ? String(tx.date).split('T')[0] : '';
    const effectiveDate = (date && date !== existingDatePart) ? date : tx.date;

    await db.dbRun(
        `UPDATE transactions SET type = ?, amount = ?, category = ?, comment = ?, tag = ?, date = ?, source_account = ?, target_account = ? WHERE id = ?`, 
        [effectiveType, parseFloat(amount), category, comment, tag, effectiveDate, sourceAccount, targetAccount, id]
    );
        
    if (effectiveType === 'expense' && comment && category) await db.learnKeyword(comment, category);
    res.json({ status: 'ok' });
}));

// --- КАТЕГОРИИ И БАЛАНСЫ ---

router.get('/categories', safeHandler(async (req, res) => {
    const expenseCats = await db.getUserCategories(req.userId, 'expense');
    const incomeCats = await db.getUserCategories(req.userId, 'income');
    const allCats = [...new Set([...expenseCats, ...incomeCats])].sort();
    res.json({
        expense: expenseCats,
        income: incomeCats,
        all: allCats
    });
}));

router.get('/balances', safeHandler(async (req, res) => {
    const data = await db.getBalances(req.userId);
    res.json(data);
}));

// --- УДАЛЕНИЕ ТРАНЗАКЦИИ ---
router.post('/transactions/delete', async (req, res) => {
    try {
        const { id } = req.body;
        await db.dbRun('DELETE FROM transactions WHERE id = ? AND user_id = ?', [id, req.userId]);
        res.json({ success: true });
    } catch (e) {
        console.error(e);
        res.status(500).json({ error: e.message });
    }
});

// Роут для скачивания
router.get('/transactions/export', async (req, res) => {
    try {
        const csv = await exportService.generateCsv(req.userId);
        
        res.header('Content-Type', 'text/csv');
        res.attachment(`finance_export_${req.userId}.csv`);
        res.send(csv);
    } catch (e) {
        console.error(e);
        res.status(500).send('Export error');
    }
});


// --- ЧЕКИ: ИСПРАВЛЕНИЕ ДАТЫ И ПРОСМОТР ФОТО ---
router.post('/receipts/:id/date', safeHandler(async (req, res) => {
    const receiptId = req.params.id;
    const { date } = req.body;
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        return res.status(400).json({ error: 'Invalid date format (expected YYYY-MM-DD)' });
    }

    const receipt = await db.dbGet('SELECT id, user_id FROM receipts WHERE id = ?', [receiptId]);
    if (!receipt || receipt.user_id !== req.userId) {
        return res.status(403).json({ error: 'Access Denied' });
    }

    await db.dbRun('UPDATE receipts SET date = ? WHERE id = ? AND user_id = ?', [date, receiptId, req.userId]);
    await db.dbRun('UPDATE transactions SET date = ? WHERE receipt_id = ? AND user_id = ?', [date, receiptId, req.userId]);
    res.json({ status: 'ok' });
}));

router.get('/receipts/:id/photo', safeHandler(async (req, res) => {
    const receipt = await db.dbGet(
        'SELECT id, user_id, photo_file_id FROM receipts WHERE id = ?',
        [req.params.id]
    );
    if (!receipt || receipt.user_id !== req.userId) {
        return res.status(404).json({ error: 'Receipt not found' });
    }
    if (!receipt.photo_file_id) {
        return res.status(404).json({ error: 'Receipt photo not found' });
    }

    const botToken = process.env.BOT_TOKEN;
    if (!botToken) {
        return res.status(500).json({ error: 'BOT_TOKEN is not configured' });
    }

    const fileInfoRes = await fetch(
        `https://api.telegram.org/bot${botToken}/getFile?file_id=${encodeURIComponent(receipt.photo_file_id)}`
    );
    const fileInfo = await fileInfoRes.json();
    if (!fileInfo.ok || !fileInfo.result?.file_path) {
        return res.status(502).json({ error: 'Failed to fetch receipt file from Telegram' });
    }

    const imgRes = await fetch(`https://api.telegram.org/file/bot${botToken}/${fileInfo.result.file_path}`);
    if (!imgRes.ok) {
        return res.status(502).json({ error: 'Failed to download receipt image' });
    }

    const contentType = imgRes.headers.get('content-type') || 'image/jpeg';
    const buffer = Buffer.from(await imgRes.arrayBuffer());
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.send(buffer);
}));

// --- АНАЛИТИКА МАГАЗИНОВ ---
router.get('/analytics/shops', safeHandler(async (req, res) => {
    const sql = `
        SELECT
            COALESCE(a.brand_name, r.shop_name) as shop_name,
            COUNT(*) as visit_count,
            SUM(r.total_sum) as total_spent,
            AVG(r.total_sum) as avg_check
        FROM receipts r
        LEFT JOIN shop_aliases a ON r.shop_name = a.raw_name AND a.user_id = r.user_id
        WHERE r.user_id = ?
        GROUP BY COALESCE(a.brand_name, r.shop_name)
        ORDER BY total_spent DESC
    `;

    const rows = await db.dbAll(sql, [req.userId]);
    res.json(rows);
}));

// --- НОВЫЙ РОУТ: ОБУЧЕНИЕ БОТА ---
// Бот будет дергать этот роут, когда пользователь ответит на вопрос "Что это за магазин?"
router.post('/shops/alias', safeHandler(async (req, res) => {
    const { raw_name, brand_name } = req.body;
    
    if (!raw_name || !brand_name) {
        return res.status(400).json({ error: 'Data missing' });
    }

    // Сохраняем или обновляем синоним (INSERT OR REPLACE)
    await db.dbRun(
        `INSERT OR REPLACE INTO shop_aliases (user_id, raw_name, brand_name) VALUES (?, ?, ?)`,
        [req.userId, raw_name, brand_name]
    );

    res.json({ status: 'ok', message: `Теперь я знаю, что ${raw_name} это ${brand_name}` });
}));

module.exports = router;

const express = require('express');
const router = express.Router();
const db = require('../../db');

router.use(async (req, res, next) => {
    if (req.userIdResolved) return next();
    try {
        if (req.user && req.user.id) {
            let effectiveId = req.user.id;
            const userRecord = await db.dbGet('SELECT telegram_id FROM users WHERE id = ?', [req.user.id]);
            if (userRecord && userRecord.telegram_id) {
                effectiveId = userRecord.telegram_id;
            }
            req.userId = effectiveId;
        }
    } catch (e) {
        console.error('Auth Middleware Error:', e);
        if (req.user) req.userId = req.user.id;
    }
    next();
});



const safeHandler = (fn) => async (req, res, next) => {
    try { await fn(req, res, next); }
    catch (e) { res.status(500).json({ error: e.message }); }
};

router.get('/utilities', safeHandler(async (req, res) => {
    const [readings, tariffs] = await Promise.all([
        db.getUtilityReadings(req.userId),
        db.getUtilityTariffs(req.userId)
    ]);
    res.json({ readings, tariffs });
}));

router.post('/utilities/action', safeHandler(async (req, res) => {
    const data = req.body;
    if (data.action === 'add') {
        await db.addUtilityReading(req.userId, data);
    } else if (data.action === 'save_month') {
        await db.saveUtilityMonth(req.userId, data);
    } else if (data.action === 'delete_month') {
        await db.deleteUtilityMonth(req.userId, data.date);
    } else if (data.action === 'delete') {
        await db.deleteUtilityReading(data.id, req.userId);
    } else if (data.action === 'save_tariff') {
        const tariff = await db.saveUtilityTariff(req.userId, data);
        return res.json({ status: 'ok', tariff });
    } else if (data.action === 'delete_tariff') {
        await db.deleteUtilityTariff(req.userId, data.id);
    }
    res.json({ status: 'ok' });
}));

// --- WORDS (Английские слова) ---
router.get('/words', safeHandler(async (req, res) => {
    const words = await db.dbAll('SELECT * FROM english_words WHERE user_id = ? ORDER BY date DESC', [req.userId]);
    res.json(words);
}));

router.post('/words/delete', safeHandler(async (req, res) => {
    const { id } = req.body;
    await db.dbRun('DELETE FROM english_words WHERE id = ? AND user_id = ?', [id, req.userId]);
    res.json({ status: 'ok' });
}));

module.exports = router;

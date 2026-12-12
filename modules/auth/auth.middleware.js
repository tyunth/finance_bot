const jwt = require('jsonwebtoken');
const db = require('../../db');

// Используем тот же секрет, что и в auth.routes.js
const JWT_SECRET = process.env.JWT_SECRET || 'super-secret-key-change-it';
const telegramIdCache = new Map();

module.exports = async (req, res, next) => {
    // 1. Ищем токен: сначала в Куках, потом в Заголовке (на всякий случай)
    const token = req.cookies.token || (req.headers.authorization && req.headers.authorization.split(' ')[1]);

    if (!token) {
        return res.status(401).json({ error: 'Unauthorized: No token provided' });
    }

    try {
        // 2. Проверяем токен
        const decoded = jwt.verify(token, JWT_SECRET);

        // 3. Сохраняем данные пользователя и сразу резолвим telegram_id (с кешем)
        req.user = decoded;
        let effectiveId = telegramIdCache.get(decoded.id);
        if (!effectiveId) {
            try {
                const userRecord = await db.dbGet('SELECT telegram_id FROM users WHERE id = ?', [decoded.id]);
                effectiveId = (userRecord && userRecord.telegram_id) ? userRecord.telegram_id : decoded.id;
                telegramIdCache.set(decoded.id, effectiveId);
            } catch (dbErr) {
                effectiveId = decoded.id;
            }
        }
        req.userId = effectiveId;
        req.userIdResolved = true;

        // 4. Логирование использования (асинхронно, не блокируем запрос)
        db.incrementUsageCounter(req.userId, req.path, 'web').catch(e => {
            console.error('Error logging usage:', e);
        });

        next();
    } catch (e) {
        console.error('🔒 AuthMiddleware: Invalid token', e.message);
        res.clearCookie('token');
        return res.status(401).json({ error: 'Unauthorized: Invalid token' });
    }
};

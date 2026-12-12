// modules/students/students.routes.js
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
        if (req.user) req.userId = req.user.id;
    }
    next();
});

// Получить всех (по умолчанию только активных, ?all=1 — всех включая архив)
router.get('/students', async (req, res) => {
    try {
        const includeInactive = req.query.all === '1' || req.query.includeInactive === '1';
        const rows = await db.getStudents(req.userId, { includeInactive });
        res.json(rows);
    } catch (e) { res.status(500).json({ error: e.message }); }
});

// Статистика
router.get('/students/stats', async (req, res) => {
    try {
        const { id } = req.query;
        const student = await db.dbGet('SELECT * FROM students WHERE id = ? AND user_id = ?', [id, req.userId]);
        if (!student) return res.status(404).json({ error: 'Student not found' });

        const [transactions, lessonHistory, subscriptionHistory] = await Promise.all([
            db.dbAll(
                'SELECT * FROM transactions WHERE user_id = ? AND type = ? AND (tag = ? OR tag LIKE ?) ORDER BY date DESC',
                [req.userId, 'income', `Ученик: ${student.name}`, `%${student.name}%`]
            ),
            db.dbAll(
                'SELECT * FROM lesson_history WHERE (user_id = ? OR user_id IS NULL) AND (student_id = ? OR student_name = ?) ORDER BY date DESC',
                [req.userId, student.id, student.name]
            ),
            db.dbAll(
                'SELECT * FROM student_subscriptions WHERE user_id = ? AND student_id = ? ORDER BY created_at DESC',
                [req.userId, student.id]
            )
        ]);
        res.json({ student, transactions, lessonHistory, subscriptionHistory });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

// Действия (Add/Edit/Delete/Archive/Subscription)
router.post('/students/action', async (req, res) => {
    try {
        const {
            action, id, is_active, lessonsCount, amount, date, comment, reason
        } = req.body;

        if (action === 'add') {
            await db.addStudent(req.userId, req.body);
        } else if (action === 'edit') {
            const existing = await db.dbGet('SELECT id FROM students WHERE id = ? AND user_id = ?', [id, req.userId]);
            if (!existing) return res.status(403).json({ error: 'Access Denied' });
            await db.updateStudent(req.body);
        } else if (action === 'delete') {
            await db.dbRun('DELETE FROM students WHERE id=? AND user_id=?', [id, req.userId]);
        } else if (action === 'toggle_active') {
            await db.setStudentActive(req.userId, id, is_active);
        } else if (action === 'buy_subscription') {
            const student = await db.purchaseStudentSubscription(req.userId, {
                studentId: id,
                lessonsCount,
                amount,
                date,
                comment
            });
            return res.json({ success: true, student });
        } else if (action === 'use_subscription_lesson') {
            const result = await db.consumeSubscriptionLesson(req.userId, id, {
                summary: reason || 'Отмечено вручную с сайта'
            });
            return res.json({ success: result.ok, lessonsLeft: result.lessonsLeft, student: result.student });
        }
        res.json({ success: true });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

// Долги
router.get('/debts', async (req, res) => {
    try {
        const rows = await db.getDebts(req.userId);
        res.json(rows);
    } catch (e) { res.status(500).json({ error: e.message }); }
});

router.post('/debts/pay', async (req, res) => {
    try {
        await db.payDebt(req.body.id);
        res.json({ success: true });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

router.post('/debts/delete', async (req, res) => {
    try {
        const { id } = req.body;
        await db.dbRun('DELETE FROM debts WHERE id = ? AND user_id = ?', [id, req.userId]);
        res.json({ success: true });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

module.exports = router;

const cron = require('node-cron');
const db = require('../db');
const config = require('../config');

// Подключаем модули
const calendarService = require('../modules/calendar/calendar.service');
const sportService = require('../modules/sport/sport.service');
const { sendMorningBriefing } = require('../modules/utilities/briefing.js');
const { sendEveningReminder } = require('../modules/media/1se.bot');

module.exports = (bot) => {
    console.log('⏰ Cron Manager initialized');

    // 1. Утренняя сводка (02:00 UTC = 07:00/08:00 Local)
    cron.schedule('0 2 * * *', async () => {
        await runDailyBackup(bot);
        // Ждем 3 сек, чтобы бэкап успел отправиться
        await new Promise(r => setTimeout(r, 3000));
        await sendMorningBriefing(bot, config.ADMIN_ID);
    });

    // 2. Вечерний спорт (15:00 UTC = 20:00/21:00 Local)
    cron.schedule('0 15 * * *', async () => {
        // 🔥 Теперь вызываем умную проверку из сервиса
        await sportService.processEveningReminders(bot);
    });

    // 3. Поллинг календаря (каждый час)
    setInterval(async () => {
        // Проверяем уроки для админа (или можно переделать под всех)
        await calendarService.checkLessons(bot, config.ADMIN_ID);
    }, 60 * 60 * 1000);

    // 4. Проверка практики в 12:00 UTC и вопрос о добирании
    cron.schedule('0 12 * * *', async () => {
        await calendarService.checkPracticeAndAsk(bot, config.ADMIN_ID);
    });

    // 5. Вечернее напоминание о видео (16:00 UTC = 21:00/22:00 Local)
    cron.schedule('0 16 * * *', async () => {
        await processEveningVideoReminders(bot);
    });
};

// --- ФУНКЦИИ ---

async function runDailyBackup(bot) {
    try {
        await bot.telegram.sendDocument(config.ADMIN_ID, { 
            source: db.DB_PATH, 
            filename: `backup_${new Date().toISOString().split('T')[0]}.db` 
        });
    } catch (e) { console.error('Backup fail:', e); }
}

// Обработка вечерних напоминаний о видео
async function processEveningVideoReminders(bot) {
    console.log('🎬 Проверка вечернего напоминания о видео...');
    
    // Берем всех пользователей из базы
    const users = await db.dbAll('SELECT * FROM users');

    for (const user of users) {
        // 1. Проверяем права (modules string: "finance,sport,media" или "all")
        const modules = (user.modules || '').split(',');
        // Если медиа нет в модулях
        if (!modules.includes('media') && !modules.includes('all')) {
            continue;
        }

        // 2. Отправляем напоминание
        try {
            await sendEveningReminder(bot, user.telegram_id);
        } catch (e) {
            console.error(`Не удалось отправить напоминание юзеру ${user.telegram_id}:`, e.message);
        }
    }
}

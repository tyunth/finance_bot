const { Composer } = require('telegraf');
const sportService = require('./sport.service');
const db = require('../../db');

const bot = new Composer();

// Middleware проверки доступа
const checkAccess = async (ctx, next) => {
    const modules = await db.getUserModules(ctx.from.id);
    if (modules.includes('all') || modules.includes('sport')) return next();
    if (ctx.callbackQuery) return ctx.answerCbQuery('⛔ Модуль "Спорт" отключен.', { show_alert: true });
    return ctx.reply('⛔ Модуль "Спорт" отключен.');
};

// Команды
bot.command('sport', checkAccess, (ctx) => sportService.renderMainMenu(ctx));
bot.hears('💪 Спорт', checkAccess, (ctx) => sportService.renderMainMenu(ctx));

// Обработка всех callback-ов, начинающихся на sport_
bot.action(/^sport_/, checkAccess, (ctx) => sportService.handleCallback(ctx));

// Обработка текста (для ввода даты выходного)
bot.on('text', async (ctx, next) => {
    if (ctx.session?.state?.step === 'AWAITING_REST_DATE') {
        return sportService.handleRestDateInput(ctx);
    }
    return next();
});

module.exports = bot;

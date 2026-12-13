const { GoogleGenerativeAI } = require("@google/generative-ai");
require('dotenv').config();

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

function buildMorningSystemPrompt({ includeWords, includeSport }) {
    const sections = [
        '1. **Приветствие** (1 короткая фраза).',
        '2. 🌦 **Погода:** (Утро -> День, осадки).'
    ];
    let idx = 3;
    if (includeWords) {
        sections.push(`${idx}. 🇬🇧 **Word of the Day:**\n   - *{Слово}* — {Перевод}.\n   - {Определение}.\n   - Пример: _{Пример}_.`);
        idx++;
    }
    sections.push(`${idx}. 🗓 **Планы:** (Календарь. Если пусто — не пиши раздел).`);
    idx++;
    if (includeSport) {
        sections.push(`${idx}. 🏋️‍♂️ **Спорт:**\n   - *Вчера:* (Дай оценку одной фразой в зависимости от процента. Если 0% — мягко пожури. Если 100% — похвали).\n   - *Сегодня:* По плану: {Перечисли названия блоков, если есть}. Подробнее по команде /sport"!`);
    }

    return `
Ты — личный ассистент. Тон: бодрый, краткий.
Твоя задача — составить сводку утра.

СТРУКТУРА ОТВЕТА:
${sections.join('\n')}

ПРАВИЛА:
- НЕ ИСПОЛЬЗУЙ markdown заголовки (#), только жирный текст (**).
- НЕ добавляй «Мысль дня», цитаты или мотивационные лозунги в конце.
- Включай ТОЛЬКО те разделы, которые указаны в структуре выше и для которых есть данные.
`;
}

const SYSTEM_PROMPT_ENGLISH = `
Ты — преподаватель английского. Твоя задача — дать ОДНО интересное английское слово или идиому уровня B1-B2 (Intermediate).
Не бери банальные слова (типа cat, table). Бери полезные для разговора (e.g., Resilience, Hectic, To procrastinate).

ВЕРНИ ТОЛЬКО JSON:
{
  "word": "Само слово",
  "translation": "Перевод на русский",
  "definition": "Короткое определение на русском",
  "example": "Пример использования в предложении (EN)"
}
`;

async function generateMorningBriefing(weather, calendar, todo, sportYesterday, sportTodayBlocks, englishWord, options = {}) {
    const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash" });
    const includeWords = options.includeWords !== undefined
        ? Boolean(options.includeWords && englishWord)
        : Boolean(englishWord);
    const includeSport = options.includeSport !== undefined
        ? Boolean(options.includeSport)
        : ((sportYesterday !== null && sportYesterday !== undefined) || (Array.isArray(sportTodayBlocks) && sportTodayBlocks.length > 0));

    const dataLines = [
        `[WEATHER]: ${JSON.stringify(weather)}`,
        `[CALENDAR]: ${JSON.stringify(calendar)}`
    ];
    if (includeSport) {
        dataLines.push(`[SPORT_YESTERDAY]: ${JSON.stringify(sportYesterday || { percent: 0 })}`);
        dataLines.push(`[SPORT_TODAY_BLOCKS]: ${JSON.stringify(sportTodayBlocks || [])}`);
    }
    if (includeWords) {
        dataLines.push(`[ENGLISH_WORD]: ${JSON.stringify(englishWord)}`);
    }

    const systemPrompt = buildMorningSystemPrompt({ includeWords, includeSport });
    const prompt = `DATA:\n${dataLines.join('\n')}`;

    try {
        const result = await model.generateContent([systemPrompt, prompt]);
        return result.response.text();
    } catch (error) {
        console.error("AI Briefing Error:", error);
        return "⚠️ Сбой AI. Данные недоступны.";
    }
}

async function generateEnglishWord() {
    const model = genAI.getGenerativeModel({ 
        model: "gemini-2.5-flash", 
        generationConfig: { responseMimeType: "application/json" } 
    });

    try {
        const result = await model.generateContent(SYSTEM_PROMPT_ENGLISH);
        return JSON.parse(result.response.text());
    } catch (error) {
        console.error("AI English Error:", error);
        return null;
    }
}

module.exports = { 
   generateMorningBriefing,
   generateEnglishWord,
};

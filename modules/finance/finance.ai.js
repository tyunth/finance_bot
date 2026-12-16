const { GoogleGenerativeAI } = require("@google/generative-ai");
require('dotenv').config();

// Инициализация (если ключ в ENV)
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

const SYSTEM_PROMPT_RECEIPT = `
    Ты — профессиональный бухгалтерский AI. Твоя задача — оцифровать чек с изображения.
    
    ВХОДНЫЕ ДАННЫЕ:
    1. Список доступных категорий пользователя: [{{CATEGORIES}}].
    
    ИНСТРУКЦИИ:
    1. Магазин: Найди название и Адрес (улица, дом). Если адреса нет, оставь пустым.
    2. Товары: Извлеки каждую позицию.
       - Для каждого товара выбери ЛУЧШУЮ категорию из списка.
       - Если товар (например, "Бананы") однозначно относится к категории (например, "Продукты" или "Фрукты"), используй её.
       - Если подходящей категории нет, используй "Другое".
    3. Математика (ВАЖНО):
       - total_sum: Итоговая сумма, написанная внизу чека.
       - calculated_sum: Просуммируй стоимость всех найденных тобой позиций.
       - Если скидка указана отдельной строкой, НЕ включай её в позиции, но укажи в поле discount.
    
    ВЕРНИ ТОЛЬКО JSON В ТАКОМ ФОРМАТЕ:
    {
      "shop": { "name": "Название", "address": "Адрес или null" },
      "date": "YYYY-MM-DD",
      "items": [
        { "name": "Название товара", "price": 1000, "qty": 1, "sum": 1000, "category": "Категория" }
      ],
      "meta": {
        "total_receipt": 0,    // Сумма из чека
        "total_calculated": 0, // Твоя сумма (price * qty для всех)
        "discount": 0          // Скидка если есть
      }
    }
`;

// Хелпер для картинки
function fileToGenerativePart(buffer, mimeType) {
    return {
        inlineData: {
            data: buffer.toString("base64"),
            mimeType
        },
    };
}

const RECEIPT_MODELS = ["gemini-2.5-flash", "gemini-2.5-flash-lite"];
const REQUEST_TIMEOUT_MS = 20000;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function classifyAiError(error) {
    const status = error?.status || error?.response?.status || null;
    const msg = String(error?.message || error || '');

    if (error?.name === 'AbortError' || /abort|timeout|timed out/i.test(msg)) {
        return { errorType: 'api_timeout', status: null, isTransient: true, message: msg };
    }
    if (status === 503 || status === 429 || /\b(503|429)\b|high demand|overloaded|unavailable|rate limit|quota/i.test(msg)) {
        return { errorType: 'api_overloaded', status: status || 503, isTransient: true, message: msg };
    }
    if ((status && status >= 500) || /ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|fetch failed/i.test(msg)) {
        return { errorType: 'api_error', status, isTransient: true, message: msg };
    }
    if (error instanceof SyntaxError) {
        return { errorType: 'bad_photo', status: null, isTransient: false, message: 'Невалидный JSON от модели' };
    }
    return { errorType: 'api_error', status, isTransient: false, message: msg };
}

function isValidReceiptData(data) {
    if (!data || typeof data !== 'object') return false;
    if (!data.shop || typeof data.shop !== 'object') return false;
    if (!Array.isArray(data.items) || !data.meta || typeof data.meta !== 'object') return false;
    const hasItems = data.items.length > 0;
    const hasTotal = Number(data.meta.total_receipt) > 0 || Number(data.meta.total_calculated) > 0;
    return hasItems || hasTotal;
}

async function callReceiptModel(modelName, prompt, imagePart) {
    const model = genAI.getGenerativeModel({
        model: modelName,
        generationConfig: { responseMimeType: "application/json" }
    });
    const result = await model.generateContent([prompt, imagePart], { timeout: REQUEST_TIMEOUT_MS });
    const response = await result.response;
    const parsed = JSON.parse(response.text());
    if (!isValidReceiptData(parsed)) {
        return { ok: false, errorType: 'bad_photo', status: null, isTransient: false, message: 'На фото не найдены позиции или сумма чека' };
    }
    if (!parsed.shop.name) parsed.shop.name = 'Неизвестный магазин';
    return { ok: true, data: parsed, model: modelName };
}

async function parseReceipt(imageBuffer, categories, mimeType = "image/jpeg") {
    const categoriesStr = categories.join(', ');
    const prompt = SYSTEM_PROMPT_RECEIPT.replace('{{CATEGORIES}}', categoriesStr);
    const imagePart = fileToGenerativePart(imageBuffer, mimeType);

    let lastFailure = { errorType: 'api_error', status: null, message: 'Неизвестная ошибка' };

    for (let i = 0; i < RECEIPT_MODELS.length; i++) {
        const modelName = RECEIPT_MODELS[i];
        const maxAttempts = i === 0 ? 2 : 1;

        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
            try {
                const res = await callReceiptModel(modelName, prompt, imagePart);
                if (res.ok) return res;
                lastFailure = res;
                // Если фото не распозналось (модель ответила, но чек пустой) — попробуем резервную модель, иначе стоп
                break;
            } catch (error) {
                const info = classifyAiError(error);
                lastFailure = info;
                console.error(`AI Receipt Error (${modelName}, attempt ${attempt}):`, error);

                if (info.isTransient && attempt < maxAttempts) {
                    await sleep(1200);
                    continue;
                }
                break;
            }
        }
    }

    return {
        ok: false,
        errorType: lastFailure.errorType || 'api_error',
        status: lastFailure.status || null,
        message: lastFailure.message || 'Не удалось распознать чек'
    };
}

module.exports = { parseReceipt };

// api.js

const TG = window.Telegram?.WebApp;
let CURRENT_USER_ID = null;

// 1. Инициализация ID пользователя
if (TG && TG.initDataUnsafe && TG.initDataUnsafe.user) {
    CURRENT_USER_ID = TG.initDataUnsafe.user.id;
    TG.expand();
} else {
    const urlParams = new URLSearchParams(window.location.search);
    const paramId = urlParams.get('userId');
    if (paramId) CURRENT_USER_ID = parseInt(paramId);
}

// Определяем BASE_URL
const BASE_URL = '/budzet';
let isRedirectingToAuth = false;

// 2. Универсальная функция fetch с проверкой авторизации и таймаутом
export async function fetchWithAuth(url, options = {}) {
    if (isRedirectingToAuth) {
        throw new Error('Unauthorized');
    }

    // Если заголовков нет, создаем объект
    if (!options.headers) options.headers = {};
    
    // Добавляем ID пользователя во все запросы
    if (CURRENT_USER_ID) {
        options.headers['X-User-Id'] = CURRENT_USER_ID;
    }

    let controller = null;
    let timeoutId = null;
    let didTimeout = false;

    if (!options.signal && typeof AbortController !== 'undefined') {
        controller = new AbortController();
        options.signal = controller.signal;
        timeoutId = setTimeout(() => {
            didTimeout = true;
            controller.abort();
        }, 20000);
    }

    try {
        const res = await fetch(url, options);
        
        if (res.status === 401) {
            isRedirectingToAuth = true;
            window.location.href = '/budzet/login.html';
            throw new Error('Unauthorized');
        }
        
        return res;
    } catch (e) {
        if (didTimeout) {
            throw new Error('Сервер отвечает слишком долго (таймаут 20с)');
        }
        throw e;
    } finally {
        if (timeoutId) clearTimeout(timeoutId);
    }
}

// 3. Обертка для JSON-запросов
async function request(endpoint, method = 'GET', body = null) {
    const headers = { 'Content-Type': 'application/json' };
    
    const config = { method, headers };
    if (body) config.body = JSON.stringify(body);

    try {
        // ВАЖНО: Используем fetchWithAuth вместо обычного fetch
        const res = await fetchWithAuth(`${BASE_URL}${endpoint}`, config);
        
        if (!res.ok) throw new Error(`API Error: ${res.status}`);
        return await res.json();
    } catch (e) {
        if (!isRedirectingToAuth && e?.name !== 'AbortError') {
            console.error(`Request failed: ${endpoint}`, e);
        }
        throw e;
    }
}

// 4. Объект API
export const API = {
    getUserId: () => CURRENT_USER_ID,
    
    finance: {
        getTransactions: () => request('/transactions'),
        getFutureTransactions: (today) => request(`/transactions/future?today=${encodeURIComponent(today)}`),
        getBalances: () => request('/balances'),
        getCategories: () => request('/categories'),
        addTransaction: (data) => request('/transactions/add', 'POST', data),
        editTransaction: (data) => request('/transactions/edit', 'POST', data),
        deleteTransaction: (id) => request('/transactions/delete', 'POST', { id }),
        transfer: (data) => request('/transactions/transfer', 'POST', data),
        createDeposit: (data) => request('/accounts/deposit', 'POST', data),
        reconcileBalance: (data) => request('/accounts/reconcile', 'POST', data),
        addCategory: (data) => request('/categories/add', 'POST', data),
        renameCategory: (data) => request('/categories/rename', 'POST', data),
        deleteCategory: (data) => request('/categories/delete', 'POST', data),
        getKeywords: () => request('/keywords'),
        deleteKeyword: (keyword) => request('/keywords/delete', 'POST', { keyword }),
        getReceipts: () => request('/receipts'),
        saveShopAlias: (raw_name, brand_name) => request('/shops/alias', 'POST', { raw_name, brand_name }),
        deleteReceipt: (id) => request(`/receipts/${id}/delete`, 'POST'),
        updateReceiptDate: (receiptId, date) => request(`/receipts/${receiptId}/date`, 'POST', { date }),
        getReceiptPhotoBlob: async (receiptId) => {
            const res = await fetchWithAuth(`${BASE_URL}/receipts/${receiptId}/photo`);
            if (!res.ok) throw new Error(`Photo error: ${res.status}`);
            return await res.blob();
        }
    },
    students: {
        getAll: (includeInactive = false) => request(includeInactive ? '/students?all=1' : '/students'),
        getStats: (id) => request(`/students/stats?id=${id}`),
        action: (data) => request('/students/action', 'POST', data),
        getDebts: () => request('/debts'),
        payDebt: (id) => request('/debts/pay', 'POST', { id }),
        deleteDebt: (id) => request('/debts/delete', 'POST', { id })
    },
    shopping: {
        getAll: () => request('/shopping'),
        action: (data) => request('/shopping/action', 'POST', data)
    },
    todos: {
        getAll: () => request('/todos'),
        action: (data) => request('/todos/action', 'POST', data)
    },
    utilities: {
        getAll: () => request('/utilities'),
        action: (data) => request('/utilities/action', 'POST', data)
    },
    words: {
        getAll: () => request('/words'),
        delete: (id) => request('/words/delete', 'POST', { id })
    },
    trash: {
        getAll: () => request('/trash'),
        restore: (type, id) => request('/trash/restore', 'POST', { type, id })
    },
    system: {
        getConfig: () => request('/config'),
        getKPI: (month) => request(`/stats/kpi?month=${month}`),
        getUsers: () => request('/admin/users'),
        updateModules: (telegramId, modules) => request('/admin/users/modules', 'POST', { telegramId, modules }),
        getAdminDebts: () => request('/admin/debts'),
        deleteAdminDebt: (id) => request('/admin/debts/delete', 'POST', { id }),
        getMe: () => request('/users/me'),
        getSettings: () => request('/settings'),
        saveSetting: (key, value) => request('/settings', 'POST', { key, value })
    },
    usage: {
        getMyStats: () => request('/usage/me'),
        getAverageStats: (type, startDate, endDate) => {
            const params = new URLSearchParams();
            if (type) params.append('type', type);
            if (startDate) params.append('startDate', startDate);
            if (endDate) params.append('endDate', endDate);
            return request(`/admin/usage/average?${params}`);
        },
        getAllStats: (type, startDate, endDate) => {
            const params = new URLSearchParams();
            if (type) params.append('type', type);
            if (startDate) params.append('startDate', startDate);
            if (endDate) params.append('endDate', endDate);
            return request(`/admin/usage/all?${params}`);
        }
    },
    files: {
        getAll: () => request('/files'),
        upload: async (formData) => {
            const res = await fetchWithAuth(`${BASE_URL}/files/upload`, {
                method: 'POST',
                body: formData
            });
            if (!res.ok) throw new Error(`Upload failed: ${res.status}`);
            return await res.json();
        },
        delete: (id) => request(`/files/${id}`, 'DELETE')
    }
};

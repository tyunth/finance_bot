import { API } from './api.js';
import { formatCurrency, formatDateISO } from './utils.js';
import { fetchWithAuth } from './api.js';

let STATE = {
    categories: [],
    categoriesByType: { expense: [], income: [] },
    transactions: [],
    accounts: [],
    charts: {},
    shopping: [],
    words: [],
    utilities: { readings: [], tariffs: [] },
    me: { role: 'user', modules: 'all' },
    balances: {},
    receiptPhotoUrls: {}
};
const DEFAULT_INCOME_CATEGORIES = ['Репетиторство', 'Стипендия', 'Зарплата', 'Фриланс', 'Подарок', 'Проценты', 'Кэшбэк', 'Другое'];
let CHART_DATA = { dayOfWeekMap: [], dayOfMonthMap: [] };
let CURRENT_TODO_FILTER = 'urgent';
let CURRENT_FILTERED_DATA = []; // 🔥 НОВАЯ ПЕРЕМЕННАЯ (хранит результат глобального фильтра)
const ALL_MODULES = ['finance', 'students', 'shopping', 'utilities', 'todos', 'sport', 'calendar', 'words', 'media'];

document.addEventListener('DOMContentLoaded', async () => {
    console.log('🚀 App Started');
    setupEventListeners();
    initSnowToggle(); // Запускаем снег
    await initData();
    const firstVisibleTab = Array.from(document.querySelectorAll('.js-tab-btn'))
        .find(b => !b.classList.contains('hidden'))?.dataset.tab || 'analytics';
    switchTab(firstVisibleTab);
});

function setupEventListeners() {
    // Навигация
    document.querySelectorAll('.js-tab-btn').forEach(btn => {
        btn.addEventListener('click', (e) => switchTab(e.target.dataset.tab));
    });
    document.getElementById('btn-reload')?.addEventListener('click', () => location.reload());

    document.getElementById('tx-search')?.addEventListener('input', filterTransactionsList);
    document.getElementById('tx-tag-filter')?.addEventListener('change', filterTransactionsList);
    
    // 3. 🔥 ФИЛЬТРЫ (КНОПКИ)
    // Кнопка "Применить" (Стрелка)
    document.getElementById('btn-apply-filter')?.addEventListener('click', applyFilters);
    
    // Кнопка "Сброс"
    document.getElementById('btn-reset-filter')?.addEventListener('click', resetFilters);
    
    // Поиск по нажатию Enter
    document.getElementById('filter-search')?.addEventListener('keydown', (e) => {
        if(e.key === 'Enter') applyFilters();
    });
    document.getElementById('filter-search')?.addEventListener('change', applyFilters);

    // Модалка Транзакции
    document.getElementById('btn-open-add-tx')?.addEventListener('click', () => openTxModal());
    document.getElementById('form-tx')?.addEventListener('submit', handleTxSubmit);

    // Обработчик изменения типа транзакции в модальном окне
    const txTypeSelect = document.querySelector('#form-tx select[name="type"]');
    if (txTypeSelect) {
        txTypeSelect.addEventListener('change', function() {
            fillCategorySelects(this.value);
        });
    }
    
    // Дела
    document.getElementById('form-todo')?.addEventListener('submit', handleTodoSubmit);
    document.getElementById('todo-list')?.addEventListener('click', handleTodoClick);
    ['urgent', 'medium', 'later'].forEach(p => {
        document.getElementById(`tf-${p}`)?.addEventListener('click', () => setTodoFilter(p));
    });

    // Обработка формы добавления
    document.getElementById('form-shopping')?.addEventListener('submit', handleShoppingSubmit);

    // 🔥 ПОКАЗЫВАЕМ ПОЛЯ ЦЕНЫ И ССЫЛКИ ПРИ ВЫБОРЕ ТИПА
    document.querySelector('select[name="type"]')?.addEventListener('change', (e) => {
        const priceInput = document.getElementById('shop-price-input');
        const urlInput = document.getElementById('shop-url-input');
        // Если Вишлист или Маркет - показываем доп. поля
        const isAdvanced = ['wish', 'market'].includes(e.target.value);
        
        if (isAdvanced) {
            priceInput.classList.remove('hidden');
            urlInput.classList.remove('hidden');
        } else {
            priceInput.classList.add('hidden');
            urlInput.classList.add('hidden');
        }
    });
    
    // Обработка формы редактирования (которую мы добавили в HTML)
    document.getElementById('form-shop-edit')?.addEventListener('submit', handleShoppingEditSubmit);
    ['list-buy', 'list-market', 'list-wish'].forEach(id => {
        document.getElementById(id)?.addEventListener('click', handleShoppingClick);
    });

    // Файлы
    document.getElementById('form-upload-file')?.addEventListener('submit', handleFileUpload);
    document.getElementById('files-list')?.addEventListener('click', handleFileClick);

    // Слова (flashcards)
    document.getElementById('btn-start-flashcards')?.addEventListener('click', startFlashcards);
    document.getElementById('btn-prev-word')?.addEventListener('click', prevWord);
    document.getElementById('btn-next-word')?.addEventListener('click', nextWord);
    document.getElementById('btn-exit-flashcards')?.addEventListener('click', exitFlashcards);
    document.getElementById('flashcard-card')?.addEventListener('click', flipCard);

    // --- ФИКС УДАЛЕНИЯ ТРАНЗАКЦИЙ ---
    document.getElementById('table-body')?.addEventListener('click', (e) => {
        const receiptBtn = e.target.closest('.js-view-receipt');
        if (receiptBtn) {
            openReceiptPhotoZoom(receiptBtn.dataset.receiptId);
            return;
        }
        // Редактирование
        const editBtn = e.target.closest('.js-edit-tx');
        if (editBtn) {
            const tx = STATE.transactions.find(t => t.id === parseInt(editBtn.dataset.id));
            if (tx) openTxModal(tx);
        }
        // Удаление
        const delBtn = e.target.closest('.js-del-tx');
        if (delBtn) {
            if(confirm('Удалить эту запись?')) {
                deleteTransaction(delBtn.dataset.id);
            }
        }
    });

    // Траты из будущего, чеки, категории и счета
    document.getElementById('btn-open-future-tx')?.addEventListener('click', openFutureTransactionsModal);
    document.getElementById('future-tx-list')?.addEventListener('click', handleFutureTxClick);
    document.getElementById('btn-toggle-tx-receipt')?.addEventListener('click', toggleTxModalReceiptPhoto);
    document.getElementById('tx-receipt-img')?.addEventListener('click', () => {
        const receiptId = document.getElementById('tx-receipt-img')?.dataset.receiptId;
        if (receiptId) openReceiptPhotoZoom(receiptId);
    });
    document.getElementById('btn-close-receipt-photo')?.addEventListener('click', closeReceiptPhotoZoom);
    document.getElementById('modal-receipt-photo')?.addEventListener('click', (e) => {
        if (e.target.id === 'modal-receipt-photo') closeReceiptPhotoZoom();
    });

    document.getElementById('btn-open-transfer')?.addEventListener('click', openTransferModal);
    document.getElementById('form-transfer')?.addEventListener('submit', handleTransferSubmit);
    document.getElementById('btn-open-deposit')?.addEventListener('click', openDepositModal);
    document.getElementById('form-deposit')?.addEventListener('submit', handleDepositSubmit);
    document.getElementById('btn-open-reconcile')?.addEventListener('click', openReconcileModal);
    document.getElementById('reconcile-account')?.addEventListener('change', updateReconcilePreview);
    document.getElementById('form-reconcile')?.addEventListener('submit', handleReconcileSubmit);

    document.getElementById('btn-open-categories')?.addEventListener('click', openCategoriesModal);
    document.getElementById('form-add-category')?.addEventListener('submit', handleAddCategorySubmit);
    document.getElementById('modal-categories')?.addEventListener('click', handleCategoriesModalClick);

    document.getElementById('btn-open-receipts')?.addEventListener('click', openReceiptsModal);
    document.getElementById('receipts-mgr-list')?.addEventListener('click', handleReceiptsManagerClick);

    // Коммуналка
    document.getElementById('utility-bulk-form')?.addEventListener('submit', handleUtilitySubmit);
    document.getElementById('utility-bulk-form')?.addEventListener('input', handleUtilityFormInput);
    document.getElementById('util-month')?.addEventListener('change', () => onUtilityMonthChanged(true));
    document.getElementById('util-prev-month')?.addEventListener('click', () => shiftUtilityMonth(-1));
    document.getElementById('util-next-month')?.addEventListener('click', () => shiftUtilityMonth(1));
    document.getElementById('util-tariff-select')?.addEventListener('change', onUtilityTariffChanged);
    document.getElementById('util-chart-mode')?.addEventListener('change', renderUtilityChart);
    document.getElementById('util-chart-service')?.addEventListener('change', renderUtilityServiceChart);
    document.getElementById('util-chart-metric')?.addEventListener('change', renderUtilityServiceChart);
    document.getElementById('btn-open-util-tariffs')?.addEventListener('click', openUtilityTariffsModal);
    document.getElementById('form-utility-tariff')?.addEventListener('submit', handleUtilityTariffSubmit);
    document.getElementById('btn-reset-util-tariff')?.addEventListener('click', resetUtilityTariffForm);
    document.getElementById('util-tariffs-list')?.addEventListener('click', handleUtilityTariffsListClick);
    document.getElementById('utility-list')?.addEventListener('click', handleUtilityTableClick);

    // Ученики
    document.getElementById('form-student')?.addEventListener('submit', handleStudentSubmit);
    document.getElementById('btn-delete-student')?.addEventListener('click', deleteStudent);
    document.getElementById('btn-students-active')?.addEventListener('click', () => setStudentsFilter('active'));
    document.getElementById('btn-students-archive')?.addEventListener('click', () => setStudentsFilter('archive'));
    document.getElementById('student-payment-mode')?.addEventListener('change', (e) => {
        document.getElementById('student-sub-fields')?.classList.toggle('hidden', e.target.value !== 'subscription');
    });
    document.getElementById('form-student-sub')?.addEventListener('submit', handleStudentSubSubmit);

    // Корзина и Модалки
    document.getElementById('btn-open-trash')?.addEventListener('click', openTrash);
    document.getElementById('trash-list')?.addEventListener('click', handleTrashClick);
    document.querySelectorAll('.btn-close-modal').forEach(btn => btn.addEventListener('click', closeAllModals));
    window.onclick = (e) => {
        if (e.target && e.target.id && e.target.id.startsWith('modal-') && e.target.id !== 'modal-receipt-photo') {
            closeAllModals();
        }
    };

    document.getElementById('todo-list')?.addEventListener('change', async (e) => {
        if (e.target.classList.contains('js-change-period')) {
            const id = e.target.dataset.id;
            const newPeriod = e.target.value;
            
            // Отправляем на сервер
            await API.todos.action({ action: 'update_period', id, period: newPeriod });
            
            // Перегружаем список (чтобы задача улетела в нужную категорию сортировки)
            loadTodos();
        }
    });
}

function applyFinancePayload(cats, txs, bal) {
    if (Array.isArray(cats)) {
        STATE.categories = cats;
        STATE.categoriesByType = {
            income: DEFAULT_INCOME_CATEGORIES,
            expense: cats.filter(c => !DEFAULT_INCOME_CATEGORIES.includes(c) || c === 'Другое')
        };
    } else {
        const expenseCats = cats.expense || [];
        const incomeCats = (cats.income && cats.income.length) ? cats.income : DEFAULT_INCOME_CATEGORIES;
        STATE.categoriesByType = { expense: expenseCats, income: incomeCats };
        STATE.categories = cats.all || [...new Set([...expenseCats, ...incomeCats])].sort();
    }
    STATE.transactions = txs;
    STATE.accounts = bal.accountsList || [];
    STATE.balances = bal.balances || {};
    updateFutureTxBadge();

    renderBalances(STATE.balances);
    fillCategorySelects();
    fillTagSelects();
    loadShopAnalytics();
}

async function refreshFinanceData() {
    const [cats, txs, bal] = await Promise.all([
        API.finance.getCategories(),
        API.finance.getTransactions(),
        API.finance.getBalances()
    ]);
    applyFinancePayload(cats, txs, bal);
    renderAnalyticsFromState();

    const now = new Date();
    const monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    try {
        const kpiData = await API.system.getKPI(monthKey);
        document.getElementById('stat-lessons-count').textContent = kpiData.count || 0;
    } catch (e) { console.error('KPI Error:', e); }
}

// --- INIT DATA ---
async function initData() {
    try {
        const exportBtn = document.getElementById('btn-export-csv');
        if (exportBtn) {
            exportBtn.href = `/budzet/transactions/export?userId=${API.getUserId()}`;
        }

        // --- ИСПРАВЛЕНИЕ НАЧАЛО: Безопасная загрузка прав ---
        let me = { role: 'user', modules: 'all' }; // Дефолт (на время разработки)
        try {
            me = await API.system.getMe();
        } catch (error) {
            if (error?.message === 'Unauthorized' || error?.name === 'AbortError') {
                return;
            }
            console.warn('⚠️ API /users/me не найден (404) или ошибка сети. Использую стандартные права.');
            // Не выкидываем ошибку дальше, чтобы приложение загрузилось
        }
        STATE.me = me;
        applyModules(me.modules, me.role);
        // --- ИСПРАВЛЕНИЕ КОНЕЦ ---

        // 1. Грузим основные данные
        const [cats, txs, bal] = await Promise.all([
            API.finance.getCategories(),
            API.finance.getTransactions(),
            API.finance.getBalances()
        ]);
        applyFinancePayload(cats, txs, bal);
        
        // 2. Устанавливаем фильтры дат (всегда: начало месяца - сегодня для избежания проблем с кешем)
        const now = new Date();
        const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
        document.getElementById('filter-date-start').value = formatDateISO(startOfMonth);
        document.getElementById('filter-date-end').value = formatDateISO(now);

        // 3. Показываем интерфейс
        document.getElementById('loading').classList.add('hidden');
        applyModules(me.modules, me.role);

        // 4. Отрисовка
        renderAnalyticsFromState(); 
        
        // 5. Грузим остальные модули
        loadTodos();
        loadShopping();
        loadDebts();
        loadStudents();
        if(me.role === 'admin') loadAdmin(); // Загружаем админку только если роль admin

        // KPI
        const monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
        try {
            const kpiData = await API.system.getKPI(monthKey);
            document.getElementById('stat-lessons-count').textContent = kpiData.count || 0;
        } catch (e) { console.error('KPI Error:', e); }

    } catch (e) {
        if (e?.message === 'Unauthorized' || e?.name === 'AbortError') return;
        console.error(e);
        document.getElementById('loading').textContent = 'Ошибка загрузки данных: ' + e.message;
    }
}
// --- TABS & UI ---
function switchTab(tab) {
    document.querySelectorAll('.tab-content').forEach(el => el.classList.add('hidden'));
    document.getElementById(`tab-${tab}`).classList.remove('hidden');
    document.querySelectorAll('.js-tab-btn').forEach(b => {
        b.classList.remove('active-tab');
        b.classList.remove('bg-blue-50');
        b.classList.remove('text-blue-600');
        if(b.dataset.tab === tab) {
            b.classList.add('active-tab');
        }
    });
    
    // Lazy load
    if(tab === 'utilities') loadUtilities();
    if(tab === 'calendar') initCalendar();
    if(tab === 'words') loadWords();
    if(tab === 'files') loadFiles();
    if(tab === 'admin') loadAdmin();
}

function applyModules(modules, role) {
    const modList = Array.isArray(modules)
        ? modules
        : String(modules || '').split(',').map(m => m.trim()).filter(Boolean);
    const isAll = modList.includes('all');
    const hasMod = (mod) => isAll || modList.includes(mod);

    // Вкладка админки доступна по роли admin
    const adminBtn = document.getElementById('nav-btn-admin');
    if (adminBtn) adminBtn.classList.toggle('hidden', role !== 'admin');

    // Вкладки модулей (работает и для обычных пользователей, и для админа)
    ['students', 'shopping', 'utilities', 'calendar', 'words'].forEach(mod => {
        const btn = document.getElementById(`nav-btn-${mod}`);
        if (btn) btn.classList.toggle('hidden', !hasMod(mod));
    });

    // Финансы (Аналитика + История + панель фильтров)
    const hasFinance = hasMod('finance');
    document.getElementById('nav-btn-analytics')?.classList.toggle('hidden', !hasFinance);
    document.getElementById('nav-btn-transactions')?.classList.toggle('hidden', !hasFinance);
    document.getElementById('filter-panel')?.classList.toggle('hidden', !hasFinance);

    // Боковая панель "Дела" (todos)
    const todosAside = document.getElementById('aside-todos');
    if (todosAside) {
        todosAside.style.display = hasMod('todos') ? '' : 'none';
    }

    // Если активная вкладка стала скрытой, переключаемся на первую доступную
    const activeTabBtn = document.querySelector('.js-tab-btn.active-tab');
    if (activeTabBtn && activeTabBtn.classList.contains('hidden')) {
        const firstVisible = Array.from(document.querySelectorAll('.js-tab-btn'))
            .find(b => !b.classList.contains('hidden'));
        if (firstVisible) switchTab(firstVisible.dataset.tab);
    }
}

// --- FINANCE ANALYTICS ---
function applyFilters() {
    // 1. Считываем значения
    const start = new Date(document.getElementById('filter-date-start').value);
    const end = new Date(document.getElementById('filter-date-end').value);
    end.setHours(23, 59, 59);
    
    const type = document.getElementById('filter-type').value;       // Тип
    const cat = document.getElementById('filter-category').value;    // Категория
    const tag = document.getElementById('filter-tag').value;         // Тег
    const search = document.getElementById('filter-search').value.toLowerCase().trim(); // Поиск
    
    // 2. Фильтруем данные (Строгий фильтр по всем полям)
    const filtered = STATE.transactions.filter(t => {
        const d = new Date(t.date);
        
        // Проверка даты
        const matchesDate = d >= start && d <= end;
        
        // Проверка Типа (income/expense/transfer/ALL)
        const matchesType = type === 'ALL' || t.type === type;

        // Проверка Категории
        const matchesCat = cat === 'ALL' || t.category === cat;
        
        // Проверка Тега
        const matchesTag = !tag || (t.tag && t.tag === tag);

        // Проверка Поиска (по сумме, комменту или категории)
        const matchesSearch = !search || 
            (t.comment && t.comment.toLowerCase().includes(search)) ||
            (t.category && t.category.toLowerCase().includes(search)) ||
            (t.amount.toString().includes(search));
        
        return matchesDate && matchesType && matchesCat && matchesTag && matchesSearch;
    });
    
    // 3. Обновляем ВСЁ
    renderAnalytics(filtered);     // Графики и цифры
    renderTable(filtered);         // Таблица истории
    renderDepositStats(filtered);  // Блок накоплений

    // 4. Для графика "Динамика по месяцам" (Soft Filter)
    // Ему нужны данные за всё время, но с учетом фильтров Типа/Категории/Поиска
    const historyData = STATE.transactions.filter(t => {
        const matchesType = type === 'ALL' || t.type === type;
        const matchesCat = cat === 'ALL' || t.category === cat;
        const matchesTag = !tag || (t.tag && t.tag === tag);
        const matchesSearch = !search || 
            (t.comment && t.comment.toLowerCase().includes(search)) ||
            (t.category && t.category.toLowerCase().includes(search)) ||
            (t.amount.toString().includes(search));
            
        return matchesType && matchesCat && matchesTag && matchesSearch;
    });
    renderMonthlyHistory(historyData);
}

// 🔥 НОВАЯ ФУНКЦИЯ: Локальный поиск в таблице
function filterTransactionsList() {
    const query = document.getElementById('tx-search').value.toLowerCase();
    const tagFilter = document.getElementById('tx-tag-filter').value;

    const finalData = CURRENT_FILTERED_DATA.filter(t => {
        // Поиск по тексту (сумма, коммент, категория)
        const textMatch = !query || 
            (t.comment && t.comment.toLowerCase().includes(query)) ||
            (t.category && t.category.toLowerCase().includes(query)) ||
            t.amount.toString().includes(query);
            
        // Поиск по тегу из выпадашки
        const tagMatch = !tagFilter || (t.tag === tagFilter);

        return textMatch && tagMatch;
    });

    renderTable(finalData);
}

window.renderAnalyticsFromState = () => {
    applyFilters(); // Перезапускаем фильтрацию с текущими настройками
};

function renderAnalytics(data) {
    let inc = 0, exp = 0;
    
    const expMap = {}; 
    const incMap = {}; 
    const dayOfWeekMap = new Array(7).fill(0); 

    const groupByExp = document.getElementById('chart-group-expense')?.value || 'category';
    const groupByInc = document.getElementById('chart-group-income')?.value || 'category';

    data.forEach(t => {
        if (t.type === 'transfer') return;
        const amount = t.amount;
        const d = new Date(t.date);

        if (t.type === 'income') {
            if(t.category !== 'Депозит') {
                inc += amount;
                const key = groupByInc === 'tag' ? (t.tag || 'Нет тега') : t.category;
                incMap[key] = (incMap[key] || 0) + amount;
            }
        }
        if (t.type === 'expense') {
            exp += amount;
            const key = groupByExp === 'tag' ? (t.tag || 'Нет тега') : t.category;
            expMap[key] = (expMap[key] || 0) + amount;
            
            let dayIdx = d.getDay(); 
            dayIdx = (dayIdx === 0) ? 6 : dayIdx - 1;
            dayOfWeekMap[dayIdx] += amount;
        }
    });

    document.getElementById('stat-income').textContent = formatCurrency(inc);
    document.getElementById('stat-expense').textContent = formatCurrency(exp);
    const bal = inc - exp;
    const balEl = document.getElementById('stat-balance');
    balEl.textContent = formatCurrency(bal);
    balEl.className = `text-2xl font-extrabold ${bal >= 0 ? 'text-gray-900' : 'text-red-500'}`;

    renderDoughnut('chartCategories', expMap, 'cat');
    renderDoughnut('chartIncome', incMap, 'inc');
    
    // 🔥 УБРАЛИ ОТСЮДА renderBarChart / monthMap
    
    renderDayOfWeekChart(dayOfWeekMap);
    renderTopExpenses(data);
}

// --- НОВАЯ ФУНКЦИЯ ДЛЯ ГРАФИКА МЕСЯЦЕВ ---
function renderMonthlyHistory(data) {
    const monthMap = {};

    data.forEach(t => {
        if (t.type === 'transfer') return;
        const d = new Date(t.date);
        // Ключ YYYY-MM
        const mKey = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
        
        if (!monthMap[mKey]) monthMap[mKey] = { inc: 0, exp: 0 };

        if (t.type === 'income' && t.category !== 'Депозит') {
            monthMap[mKey].inc += t.amount;
        }
        if (t.type === 'expense') {
            monthMap[mKey].exp += t.amount;
        }
    });

    // Сортируем месяцы (строковая сортировка ISO даты работает корректно)
    let sortedMonths = Object.keys(monthMap).sort();

    // Опционально: Берем только последние 12 месяцев с активностью, чтобы график не сжимался
    if (sortedMonths.length > 12) {
        sortedMonths = sortedMonths.slice(-12);
    }

    renderBarChart('chartMonthly', sortedMonths, 
        sortedMonths.map(m => monthMap[m].inc), 
        sortedMonths.map(m => monthMap[m].exp)
    );
}

// --- ХЕЛПЕР: График по дням недели (Сумма) ---
function renderDayOfWeekChart(dataArray) { // Ожидает массив [Пн, Вт, ... Вс]
    const ctx = document.getElementById('chartDays');
    if(!ctx) return;
    
    const labels = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
    
    if(STATE.charts.days) STATE.charts.days.destroy();
    
    STATE.charts.days = new Chart(ctx, {
        type: 'bar',
        data: {
            labels,
            datasets: [{ 
                label: 'Сумма', 
                data: dataArray, 
                backgroundColor: '#60a5fa', 
                borderRadius: 4 
            }]
        },
        options: { 
            responsive: true, 
            maintainAspectRatio: false, 
            scales: { y: { beginAtZero: true } },
            plugins: { legend: { display: false } }
        }
    });
}

// --- ХЕЛПЕР ДЛЯ ТЕГОВ ---
function fillTagSelects() {
    const tags = new Set();
    STATE.transactions.forEach(t => {
        if(t.tag && t.tag.trim()) tags.add(t.tag.trim());
    });

    const opts = Array.from(tags).sort().map(t => `<option value="${t}">${t}</option>`).join('');

    // 1. Глобальный фильтр
    const filterEl = document.getElementById('filter-tag');
    if(filterEl) filterEl.innerHTML = '<option value="">Все теги</option>' + opts;

    // 2. 🔥 Поиск в истории
    const searchEl = document.getElementById('tx-tag-filter');
    if(searchEl) searchEl.innerHTML = '<option value="">Все теги</option>' + opts;
}



// --- ХЕЛПЕР: Топ-10 Трат ---
function renderTopExpenses(data) {
    const list = document.getElementById('top-expenses-list');
    if(!list) return;
    
    // Фильтруем расходы, сортируем по убыванию, берем топ-10
    const top = data.filter(t => t.type === 'expense')
                    .sort((a,b) => b.amount - a.amount)
                    .slice(0, 10);
    
    list.innerHTML = top.map((t, i) => `
        <div class="flex justify-between items-center p-2 bg-gray-50 rounded-lg text-sm mb-1">
            <div class="flex items-center min-w-0 gap-2">
                <span class="font-bold text-gray-400 w-4 text-center">${i+1}.</span>
                <div class="truncate">
                    <span class="font-bold text-gray-800">${t.category}</span>
                    <span class="text-xs text-gray-500 ml-1">${t.comment || ''}</span>
                </div>
            </div>
            <span class="font-bold text-red-600 whitespace-nowrap ml-2">${formatCurrency(t.amount)}</span>
        </div>
    `).join('');
}

// --- UTILITIES (КОММУНАЛКА) ---
const UTIL_FIXED_SERVICES = ['Мусор', 'ОСИ Управление', 'ОСИ Накопление', 'Казахтелеком', 'Домофон'];

function shiftMonthStr(monthStr, delta) {
    const [y, m] = String(monthStr).split('-').map(Number);
    if (!y || !m) return monthStr;
    const d = new Date(y, m - 1 + delta, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function getLatestReadingBefore(service, beforeMonth) {
    const rows = (STATE.utilities?.readings || [])
        .filter(r => r.service === service && r.date && r.date < beforeMonth)
        .sort((a, b) => String(b.date).localeCompare(String(a.date)));
    return rows[0] || null;
}

function getSelectedUtilityTariff() {
    const tariffs = STATE.utilities?.tariffs || [];
    const sel = document.getElementById('util-tariff-select');
    const selectedId = sel ? parseInt(sel.value) : null;
    return tariffs.find(t => t.id === selectedId) || tariffs[0] || null;
}

function pickDefaultTariffForMonth(monthStr) {
    const tariffs = STATE.utilities?.tariffs || [];
    if (!tariffs.length) return null;
    const sorted = [...tariffs].sort((a, b) => String(b.effective_from || '').localeCompare(String(a.effective_from || '')));
    return sorted.find(t => !t.effective_from || t.effective_from <= monthStr) || sorted[sorted.length - 1];
}

function renderUtilityTariffSelect(monthStr, forcedTariffId = null) {
    const sel = document.getElementById('util-tariff-select');
    if (!sel) return;
    const tariffs = STATE.utilities?.tariffs || [];
    if (!tariffs.length) {
        sel.innerHTML = '<option value="">Без тарифа (настройте справа)</option>';
        return;
    }
    sel.innerHTML = tariffs.map(t =>
        `<option value="${t.id}">${escapeHtml(t.name)}${t.effective_from ? ` (с ${escapeHtml(t.effective_from)})` : ''}</option>`
    ).join('');

    if (forcedTariffId && tariffs.some(t => t.id == forcedTariffId)) {
        sel.value = String(forcedTariffId);
    } else {
        const def = pickDefaultTariffForMonth(monthStr);
        if (def) sel.value = String(def.id);
    }
}

function applyFixedFromTariff(tariff) {
    const fixed = tariff?.fixed || {};
    document.querySelectorAll('.util-fixed-input').forEach(inp => {
        const srv = inp.dataset.service;
        inp.value = fixed[srv] !== undefined ? fixed[srv] : '';
    });
}

function hydrateUtilityFormForMonth(monthStr) {
    const readings = (STATE.utilities?.readings || []).filter(r => r.date === monthStr);
    const byService = new Map(readings.map(r => [r.service, r]));

    const lightEl = document.getElementById('val-light-read');
    const lightAmtEl = document.getElementById('val-light-amount');
    const coldEl = document.getElementById('val-water-cold');
    const hotEl = document.getElementById('val-water-hot');
    const waterAmtEl = document.getElementById('val-water-amount');
    const gasEl = document.getElementById('val-gas-read');
    const gasAmtEl = document.getElementById('val-gas-amount');
    const ptsHeatEl = document.getElementById('val-pts-heating');
    const ptsAmtEl = document.getElementById('val-pts-amount');

    [lightAmtEl, waterAmtEl, gasAmtEl, ptsAmtEl].forEach(el => { if (el) el.dataset.manualOverride = '0'; });

    const savedTariffId = readings.find(r => r.tariff_id)?.tariff_id || null;
    renderUtilityTariffSelect(monthStr, savedTariffId);
    const tariff = getSelectedUtilityTariff();

    const lightRow = byService.get('СК РЭК');
    if (lightEl) lightEl.value = (lightRow && lightRow.reading) ? lightRow.reading : '';
    if (lightAmtEl) {
        const hasAmt = lightRow && parseFloat(lightRow.amount) > 0;
        lightAmtEl.value = hasAmt ? parseFloat(lightRow.amount) : '';
        if (lightRow?.amount_is_manual) lightAmtEl.dataset.manualOverride = '1';
    }

    const waterRow = byService.get('Кызылжар су');
    if (coldEl) coldEl.value = (waterRow && waterRow.reading_cold !== null && waterRow.reading_cold !== undefined) ? waterRow.reading_cold : '';
    if (hotEl) hotEl.value = (waterRow && waterRow.reading_hot !== null && waterRow.reading_hot !== undefined) ? waterRow.reading_hot : '';
    if (waterAmtEl) {
        const hasAmt = waterRow && parseFloat(waterRow.amount) > 0;
        waterAmtEl.value = hasAmt ? parseFloat(waterRow.amount) : '';
        if (waterRow?.amount_is_manual) waterAmtEl.dataset.manualOverride = '1';
    }

    const gasRow = byService.get('Горгаз');
    if (gasEl) gasEl.value = (gasRow && gasRow.reading) ? gasRow.reading : '';
    if (gasAmtEl) {
        const hasAmt = gasRow && parseFloat(gasRow.amount) > 0;
        gasAmtEl.value = hasAmt ? parseFloat(gasRow.amount) : '';
        if (gasRow?.amount_is_manual) gasAmtEl.dataset.manualOverride = '1';
    }

    const ptsRow = byService.get('ПТС');
    if (ptsHeatEl) ptsHeatEl.value = (ptsRow && parseFloat(ptsRow.reading) > 0) ? parseFloat(ptsRow.reading) : '';
    if (ptsAmtEl) {
        const hasAmt = ptsRow && parseFloat(ptsRow.amount) > 0;
        ptsAmtEl.value = hasAmt ? parseFloat(ptsRow.amount) : '';
        if (ptsRow?.amount_is_manual) ptsAmtEl.dataset.manualOverride = '1';
    }

    applyFixedFromTariff(tariff);
    if (readings.length > 0) {
        document.querySelectorAll('.util-fixed-input').forEach(inp => {
            const row = byService.get(inp.dataset.service);
            if (row) inp.value = parseFloat(row.amount) || 0;
        });
    }

    recalcUtilityMeters();
}

function recalcUtilityMeters() {
    const monthStr = document.getElementById('util-month')?.value || '';
    const tariff = getSelectedUtilityTariff();

    // 1. Свет
    const prevLight = getLatestReadingBefore('СК РЭК', monthStr);
    const prevLightVal = prevLight && prevLight.reading ? parseFloat(prevLight.reading) : null;
    document.getElementById('util-light-prev-info').textContent =
        prevLightVal !== null ? `Прошл. (${prevLight.date}): ${prevLightVal}` : 'Прошл.: нет';

    const curLightStr = document.getElementById('val-light-read')?.value;
    const curLight = curLightStr !== '' ? parseFloat(curLightStr) : null;
    const lightAmtEl = document.getElementById('val-light-amount');
    let lightCons = null;
    let lightCalc = null;
    const lightRate = tariff ? (parseFloat(tariff.light_rate) || 0) : 0;

    if (curLight !== null && prevLightVal !== null && curLight >= prevLightVal) {
        lightCons = Math.round((curLight - prevLightVal) * 100) / 100;
        if (lightRate > 0) lightCalc = Math.round(lightCons * lightRate);
    }
    if (lightAmtEl && lightAmtEl.dataset.manualOverride !== '1') {
        lightAmtEl.value = lightCalc !== null ? lightCalc : '';
    }
    const lightFact = parseFloat(lightAmtEl?.value) || 0;
    const lightDiff = (lightCalc !== null && lightFact > 0) ? Math.round(lightFact - lightCalc) : 0;
    document.getElementById('util-light-calc-info').innerHTML =
        `Расход: <b>${lightCons !== null ? `${lightCons} кВт·ч` : '—'}</b> • Тариф: ${lightRate || '—'} ₸ • Расчёт: <b>${lightCalc !== null ? formatCurrency(lightCalc) : '—'}</b>` +
        (lightDiff !== 0 ? ` <span class="ml-1 px-1.5 py-0.5 rounded bg-yellow-200 text-yellow-900 font-bold">(${lightDiff > 0 ? '+' : ''}${lightDiff} ₸)</span>` : '');

    // 2. Вода (Кызылжар су: одна ставка за любую воду + отведение)
    const prevWater = getLatestReadingBefore('Кызылжар су', monthStr);
    const prevCold = (prevWater && prevWater.reading_cold !== null && prevWater.reading_cold !== undefined) ? parseFloat(prevWater.reading_cold) : null;
    const prevHot = (prevWater && prevWater.reading_hot !== null && prevWater.reading_hot !== undefined) ? parseFloat(prevWater.reading_hot) : null;
    document.getElementById('util-water-prev-info').textContent =
        (prevCold !== null || prevHot !== null)
            ? `Прошл. (${prevWater.date}): Х=${prevCold ?? '—'} Г=${prevHot ?? '—'}`
            : 'Прошл.: нет';

    const curColdStr = document.getElementById('val-water-cold')?.value;
    const curHotStr = document.getElementById('val-water-hot')?.value;
    const curCold = curColdStr !== '' ? parseFloat(curColdStr) : null;
    const curHot = curHotStr !== '' ? parseFloat(curHotStr) : null;

    const consCold = (curCold !== null && prevCold !== null && curCold >= prevCold) ? Math.round((curCold - prevCold) * 100) / 100 : null;
    const consHot = (curHot !== null && prevHot !== null && curHot >= prevHot) ? Math.round((curHot - prevHot) * 100) / 100 : null;
    const waterSupplyRate = tariff ? ((parseFloat(tariff.water_cold_rate) || 0) + (parseFloat(tariff.water_sewer_rate) || 0)) : 0;
    let waterCalc = null;

    if (waterSupplyRate > 0 && (consCold !== null || consHot !== null)) {
        const totalM3 = (consCold || 0) + (consHot || 0);
        waterCalc = Math.round(totalM3 * waterSupplyRate);
    }

    const waterAmtEl = document.getElementById('val-water-amount');
    if (waterAmtEl && waterAmtEl.dataset.manualOverride !== '1') {
        waterAmtEl.value = waterCalc !== null ? waterCalc : '';
    }
    const waterFact = parseFloat(waterAmtEl?.value) || 0;
    const waterDiff = (waterCalc !== null && waterFact > 0) ? Math.round(waterFact - waterCalc) : 0;
    document.getElementById('util-water-calc-info').innerHTML =
        `Расход: <b>Х=${consCold !== null ? consCold : '—'}, Г=${consHot !== null ? consHot : '—'} м³</b> • Тариф: ${waterSupplyRate || '—'} ₸/м³ • Расчёт: <b>${waterCalc !== null ? formatCurrency(waterCalc) : '—'}</b>` +
        (waterDiff !== 0 ? ` <span class="ml-1 px-1.5 py-0.5 rounded bg-blue-200 text-blue-900 font-bold">(${waterDiff > 0 ? '+' : ''}${waterDiff} ₸)</span>` : '');

    // 3. Газ (Горгаз — счётчики)
    const prevGas = getLatestReadingBefore('Горгаз', monthStr);
    const prevGasVal = prevGas && prevGas.reading ? parseFloat(prevGas.reading) : null;
    const gasPrevEl = document.getElementById('util-gas-prev-info');
    if (gasPrevEl) {
        gasPrevEl.textContent = prevGasVal !== null ? `Прошл. (${prevGas.date}): ${prevGasVal}` : 'Прошл.: нет';
    }

    const curGasStr = document.getElementById('val-gas-read')?.value;
    const curGas = (curGasStr !== undefined && curGasStr !== '') ? parseFloat(curGasStr) : null;
    const gasAmtEl = document.getElementById('val-gas-amount');
    let gasCons = null;
    let gasCalc = null;
    const gasRate = tariff ? (parseFloat(tariff.gas_rate) || 0) : 0;

    if (curGas !== null && prevGasVal !== null && curGas >= prevGasVal) {
        gasCons = Math.round((curGas - prevGasVal) * 100) / 100;
        if (gasRate > 0) gasCalc = Math.round(gasCons * gasRate);
    }
    if (gasAmtEl && gasAmtEl.dataset.manualOverride !== '1') {
        gasAmtEl.value = gasCalc !== null ? gasCalc : '';
    }
    const gasFact = parseFloat(gasAmtEl?.value) || 0;
    const gasDiff = (gasCalc !== null && gasFact > 0) ? Math.round(gasFact - gasCalc) : 0;
    const gasCalcEl = document.getElementById('util-gas-calc-info');
    if (gasCalcEl) {
        gasCalcEl.innerHTML =
            `Расход: <b>${gasCons !== null ? `${gasCons} м³` : '—'}</b> • Тариф: ${gasRate || '—'} ₸ • Расчёт: <b>${gasCalc !== null ? formatCurrency(gasCalc) : '—'}</b>` +
            (gasDiff !== 0 ? ` <span class="ml-1 px-1.5 py-0.5 rounded bg-amber-200 text-amber-900 font-bold">(${gasDiff > 0 ? '+' : ''}${gasDiff} ₸)</span>` : '');
    }

    // 4. ПТС (Отопление + Нагрев ГВС из горячей воды)
    const prevPts = getLatestReadingBefore('ПТС', monthStr);
    document.getElementById('util-pts-prev-info').textContent =
        prevPts ? `Прошл. (${prevPts.date}): ${formatCurrency(parseFloat(prevPts.amount) || 0)}` : 'Прошл.: нет';

    const waterHeatRate = tariff ? (parseFloat(tariff.water_hot_rate) || 0) : 0;
    const waterHeatCalc = (consHot !== null && waterHeatRate > 0) ? Math.round(consHot * waterHeatRate) : 0;
    const heatingVal = parseFloat(document.getElementById('val-pts-heating')?.value) || 0;
    const ptsCalc = (heatingVal > 0 || waterHeatCalc > 0) ? Math.round(heatingVal + waterHeatCalc) : null;

    const ptsAmtEl = document.getElementById('val-pts-amount');
    if (ptsAmtEl && ptsAmtEl.dataset.manualOverride !== '1') {
        ptsAmtEl.value = ptsCalc !== null ? ptsCalc : '';
    }
    const ptsFact = parseFloat(ptsAmtEl?.value) || 0;
    const ptsDiff = (ptsCalc !== null && ptsFact > 0) ? Math.round(ptsFact - ptsCalc) : 0;
    const ptsInfoEl = document.getElementById('util-pts-calc-info');
    if (ptsInfoEl) {
        ptsInfoEl.innerHTML =
            `Нагрев ГВС: <b>${consHot !== null ? `${consHot} м³ × ${waterHeatRate} ₸ = ${formatCurrency(waterHeatCalc)}` : '—'}</b> • Отопление: <b>${formatCurrency(heatingVal)}</b>` +
            (ptsDiff !== 0 ? ` <span class="ml-1 px-1.5 py-0.5 rounded bg-red-200 text-red-900 font-bold">(${ptsDiff > 0 ? '+' : ''}${ptsDiff} ₸)</span>` : '');
    }

    calculateUtilityTotal(lightCalc, waterCalc, gasCalc, ptsCalc);
}

function handleUtilityFormInput(e) {
    if (['val-light-amount', 'val-water-amount', 'val-gas-amount', 'val-pts-amount'].includes(e.target.id)) {
        e.target.dataset.manualOverride = e.target.value !== '' ? '1' : '0';
    }
    if ([
        'val-light-read', 'val-water-cold', 'val-water-hot', 'val-gas-read', 'val-pts-heating',
        'val-light-amount', 'val-water-amount', 'val-gas-amount', 'val-pts-amount'
    ].includes(e.target.id)) {
        recalcUtilityMeters();
    } else {
        calculateUtilityTotal();
    }
}

function onUtilityMonthChanged(focusLight = false) {
    const monthStr = document.getElementById('util-month')?.value;
    if (!monthStr) return;
    hydrateUtilityFormForMonth(monthStr);
    if (focusLight) document.getElementById('val-light-read')?.focus();
}

function shiftUtilityMonth(delta) {
    const monthEl = document.getElementById('util-month');
    if (!monthEl || !monthEl.value) return;
    monthEl.value = shiftMonthStr(monthEl.value, delta);
    onUtilityMonthChanged(true);
}

function onUtilityTariffChanged() {
    const tariff = getSelectedUtilityTariff();
    applyFixedFromTariff(tariff);
    ['val-light-amount', 'val-water-amount', 'val-gas-amount', 'val-pts-amount'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.dataset.manualOverride = '0';
    });
    recalcUtilityMeters();
}

function calculateUtilityTotal(lightCalcArg = null, waterCalcArg = null, gasCalcArg = null, ptsCalcArg = null) {
    let total = 0;
    let fixedTotal = 0;
    document.querySelectorAll('.util-amount-input').forEach(inp => {
        const val = parseFloat(inp.value) || 0;
        total += val;
        if (inp.classList.contains('util-fixed-input')) fixedTotal += val;
    });
    document.getElementById('total-util-sum').textContent = formatCurrency(total);
    const fixedPreview = document.getElementById('util-fixed-sum-preview');
    if (fixedPreview) fixedPreview.textContent = formatCurrency(fixedTotal);

    const diffEl = document.getElementById('total-util-calc-diff');
    if (diffEl && (lightCalcArg !== null || waterCalcArg !== null || gasCalcArg !== null || ptsCalcArg !== null)) {
        const expected = (lightCalcArg ?? (parseFloat(document.getElementById('val-light-amount')?.value) || 0))
            + (waterCalcArg ?? (parseFloat(document.getElementById('val-water-amount')?.value) || 0))
            + (gasCalcArg ?? (parseFloat(document.getElementById('val-gas-amount')?.value) || 0))
            + (ptsCalcArg ?? (parseFloat(document.getElementById('val-pts-amount')?.value) || 0))
            + fixedTotal;
        const diff = Math.round(total - expected);
        diffEl.textContent = diff !== 0 ? `Расхождение с тарифом: ${diff > 0 ? '+' : ''}${formatCurrency(diff)}` : 'Совпадает с расчётом по тарифу';
        diffEl.className = `text-xs font-bold ${diff !== 0 ? 'text-amber-600' : 'text-green-600'}`;
    } else if (diffEl) {
        diffEl.textContent = '';
    }
}

async function loadUtilities(preferredMonth = null) {
    const res = await API.utilities.getAll();
    const readings = Array.isArray(res) ? res : (res.readings || []);
    const tariffs = Array.isArray(res) ? [] : (res.tariffs || []);
    STATE.utilities = { readings, tariffs };

    const monthEl = document.getElementById('util-month');
    if (preferredMonth) {
        monthEl.value = preferredMonth;
    } else if (!monthEl.value) {
        const now = new Date();
        monthEl.value = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    }

    hydrateUtilityFormForMonth(monthEl.value);
    renderUtilityKPIs();
    renderUtilityTable();
    renderUtilityChart();
    renderUtilityServiceChart();
}

function getUtilityMonthlyTotals() {
    const map = {};
    (STATE.utilities?.readings || []).forEach(r => {
        if (!r.date) return;
        if (!map[r.date]) map[r.date] = { date: r.date, total: 0, calcTotal: 0, byService: {} };
        const amt = parseFloat(r.amount) || 0;
        map[r.date].total += amt;
        map[r.date].calcTotal += (r.calculated_amount !== null && r.calculated_amount !== undefined) ? parseFloat(r.calculated_amount) : amt;
        map[r.date].byService[r.service] = r;
    });
    return Object.values(map).sort((a, b) => b.date.localeCompare(a.date));
}

function renderUtilityKPIs() {
    const months = getUtilityMonthlyTotals();
    const latestEl = document.getElementById('util-kpi-latest');
    const latestLabelEl = document.getElementById('util-kpi-latest-label');
    const momEl = document.getElementById('util-kpi-mom');
    const yoyEl = document.getElementById('util-kpi-yoy');

    if (!months.length) {
        if (latestEl) latestEl.textContent = '0';
        if (latestLabelEl) latestLabelEl.textContent = 'Нет данных';
        if (momEl) momEl.textContent = '—';
        if (yoyEl) yoyEl.textContent = '—';
        return;
    }

    const latest = months[0];
    latestEl.textContent = formatCurrency(latest.total);
    latestLabelEl.textContent = latest.date;

    const prevMonth = months.find(m => m.date === shiftMonthStr(latest.date, -1)) || months[1];
    if (prevMonth && prevMonth.total > 0) {
        const diff = latest.total - prevMonth.total;
        const pct = ((diff / prevMonth.total) * 100).toFixed(1);
        momEl.textContent = `${diff >= 0 ? '+' : ''}${formatCurrency(diff)} (${diff >= 0 ? '+' : ''}${pct}%)`;
        momEl.className = `text-lg font-extrabold mt-1 ${diff > 0 ? 'text-red-500' : 'text-green-600'}`;
    } else {
        momEl.textContent = '—';
        momEl.className = 'text-xl font-extrabold text-gray-900 mt-1';
    }

    const prevYearMonth = shiftMonthStr(latest.date, -12);
    const prevYear = months.find(m => m.date === prevYearMonth);
    if (prevYear && prevYear.total > 0) {
        const diff = latest.total - prevYear.total;
        const pct = ((diff / prevYear.total) * 100).toFixed(1);
        yoyEl.textContent = `${diff >= 0 ? '+' : ''}${formatCurrency(diff)} (${diff >= 0 ? '+' : ''}${pct}%)`;
        yoyEl.className = `text-lg font-extrabold mt-1 ${diff > 0 ? 'text-red-500' : 'text-green-600'}`;
    } else {
        yoyEl.textContent = '—';
        yoyEl.className = 'text-xl font-extrabold text-gray-900 mt-1';
    }
}

function renderUtilityTable() {
    const tbody = document.getElementById('utility-list');
    const months = getUtilityMonthlyTotals();
    const countEl = document.getElementById('util-months-count');
    if (countEl) countEl.textContent = `${months.length} мес.`;

    if (!months.length) {
        tbody.innerHTML = '<tr><td colspan="8" class="px-4 py-8 text-center text-gray-400">Квитанций пока нет</td></tr>';
        return;
    }

    tbody.innerHTML = months.map(m => {
        const light = m.byService['СК РЭК'];
        const water = m.byService['Кызылжар су'];
        const gas = m.byService['Горгаз'];
        const pts = m.byService['ПТС'];
        const fixedSum = UTIL_FIXED_SERVICES.reduce((acc, s) => acc + (parseFloat(m.byService[s]?.amount) || 0), 0);
        const diff = Math.round(m.total - m.calcTotal);

        const lightStr = light
            ? `<b>${formatCurrency(parseFloat(light.amount) || 0)}</b><div class="text-[10px] text-gray-400">${light.reading || ''}${light.consumption ? ` (${light.consumption} кВт)` : ''}</div>`
            : '—';
        const waterStr = water
            ? `<b>${formatCurrency(parseFloat(water.amount) || 0)}</b><div class="text-[10px] text-gray-400">${water.reading_cold ?? '—'}/${water.reading_hot ?? '—'}${(water.consumption_cold !== null || water.consumption_hot !== null) ? ` (${water.consumption_cold ?? 0}+${water.consumption_hot ?? 0})` : ''}</div>`
            : '—';
        const gasStr = gas
            ? `<b>${formatCurrency(parseFloat(gas.amount) || 0)}</b><div class="text-[10px] text-gray-400">${gas.reading ? `${gas.reading}${gas.consumption ? ` (${gas.consumption} м³)` : ''}` : ''}</div>`
            : '—';

        return `
            <tr class="hover:bg-blue-50/40 cursor-pointer transition js-util-row" data-month="${escapeHtml(m.date)}">
                <td class="px-4 py-2.5 font-bold text-gray-800 whitespace-nowrap">${escapeHtml(m.date)}</td>
                <td class="px-4 py-2.5">${lightStr}</td>
                <td class="px-4 py-2.5">${waterStr}</td>
                <td class="px-4 py-2.5">${gasStr}</td>
                <td class="px-4 py-2.5 text-right font-medium">${pts ? formatCurrency(parseFloat(pts.amount) || 0) : '—'}</td>
                <td class="px-4 py-2.5 text-right text-gray-500">${fixedSum > 0 ? formatCurrency(fixedSum) : '—'}</td>
                <td class="px-4 py-2.5 text-right font-extrabold text-gray-900 whitespace-nowrap">
                    ${formatCurrency(m.total)}
                    ${Math.abs(diff) > 10 ? `<div class="text-[10px] ${diff > 0 ? 'text-amber-600' : 'text-blue-600'}">${diff > 0 ? '+' : ''}${diff} vs тариф</div>` : ''}
                </td>
                <td class="px-3 py-2.5 text-right">
                    <button type="button" class="js-util-del-month text-red-300 hover:text-red-500 font-bold px-1.5" data-month="${escapeHtml(m.date)}" title="Удалить месяц">×</button>
                </td>
            </tr>
        `;
    }).join('');
}

function getCleanChartOptions(unitSuffix = '₸', stacked = false, showSumFooter = false) {
    return {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
            legend: {
                position: 'bottom',
                labels: {
                    usePointStyle: true,
                    pointStyle: 'circle',
                    boxWidth: 8,
                    padding: 14,
                    font: { size: 11, weight: '600' }
                }
            },
            tooltip: {
                backgroundColor: 'rgba(15, 23, 42, 0.92)',
                padding: 10,
                cornerRadius: 10,
                callbacks: {
                    label: (ctx) => {
                        const val = ctx.parsed.y;
                        if (val === null || val === undefined) return null;
                        return `${ctx.dataset.label}: ${new Intl.NumberFormat('ru-RU').format(val)} ${unitSuffix}`;
                    },
                    ...(showSumFooter ? {
                        footer: (items) => {
                            const sum = items.reduce((a, it) => a + (it.parsed.y || 0), 0);
                            return `Итого: ${new Intl.NumberFormat('ru-RU').format(Math.round(sum))} ${unitSuffix}`;
                        }
                    } : {})
                }
            }
        },
        scales: {
            x: {
                stacked,
                grid: { display: false },
                ticks: { font: { size: 11 }, color: '#64748b' }
            },
            y: {
                stacked,
                beginAtZero: true,
                border: { display: false },
                grid: { color: 'rgba(148, 163, 184, 0.16)' },
                ticks: {
                    font: { size: 11 },
                    color: '#64748b',
                    callback: (v) => `${new Intl.NumberFormat('ru-RU').format(v)} ${unitSuffix}`
                }
            }
        }
    };
}

function renderUtilityChart() {
    const ctx = document.getElementById('chartUtilities');
    if (!ctx) return;
    const mode = document.getElementById('util-chart-mode')?.value || 'grouped_stacked';
    const readings = STATE.utilities?.readings || [];

    if (STATE.charts.util) STATE.charts.util.destroy();

    if (mode === 'yoy_total') {
        const monthNames = ['Янв', 'Фев', 'Мар', 'Апр', 'Май', 'Июн', 'Июл', 'Авг', 'Сен', 'Окт', 'Ноя', 'Дек'];
        const byYear = {};
        readings.forEach(r => {
            if (!r.date) return;
            const [y, m] = r.date.split('-');
            const mIdx = parseInt(m) - 1;
            if (!y || mIdx < 0 || mIdx > 11) return;
            if (!byYear[y]) byYear[y] = new Array(12).fill(null);
            byYear[y][mIdx] = (byYear[y][mIdx] || 0) + (parseFloat(r.amount) || 0);
        });
        const palette = ['#94a3b8', '#f59e0b', '#10b981', '#2563eb', '#8b5cf6', '#ef4444'];
        const datasets = Object.keys(byYear).sort().map((y, idx) => ({
            label: y,
            data: byYear[y],
            borderColor: palette[idx % palette.length],
            backgroundColor: palette[idx % palette.length],
            borderWidth: 2.5,
            pointRadius: 4,
            pointHoverRadius: 6,
            tension: 0.3,
            spanGaps: true
        }));
        STATE.charts.util = new Chart(ctx, {
            type: 'line',
            data: { labels: monthNames, datasets },
            options: getCleanChartOptions('₸', false, false)
        });
        return;
    }

    if (mode === 'grouped_stacked') {
        const groups = [
            { key: 'ПТС', label: 'Тепло (ПТС)', color: '#f87171', match: s => s === 'ПТС' },
            { key: 'СК РЭК', label: 'Свет', color: '#fbbf24', match: s => s === 'СК РЭК' },
            { key: 'Кызылжар су', label: 'Вода', color: '#38bdf8', match: s => s === 'Кызылжар су' },
            { key: 'Горгаз', label: 'Газ', color: '#fb923c', match: s => s === 'Горгаз' },
            { key: 'fixed', label: 'Постоянные', color: '#94a3b8', match: s => UTIL_FIXED_SERVICES.includes(s) }
        ];
        const byMonth = {};
        readings.forEach(r => {
            if (!r.date) return;
            if (!byMonth[r.date]) byMonth[r.date] = {};
            const g = groups.find(x => x.match(r.service)) || groups[groups.length - 1];
            byMonth[r.date][g.key] = (byMonth[r.date][g.key] || 0) + (parseFloat(r.amount) || 0);
        });
        const labels = Object.keys(byMonth).sort();
        const datasets = groups.map(g => ({
            label: g.label,
            data: labels.map(m => byMonth[m][g.key] || 0),
            backgroundColor: g.color,
            borderRadius: 4,
            maxBarThickness: 42
        }));
        STATE.charts.util = new Chart(ctx, {
            type: 'bar',
            data: { labels, datasets },
            options: getCleanChartOptions('₸', true, true)
        });
        return;
    }

    const dataByMonth = {};
    const services = new Set();
    readings.forEach(i => {
        if (!dataByMonth[i.date]) dataByMonth[i.date] = {};
        dataByMonth[i.date][i.service] = (dataByMonth[i.date][i.service] || 0) + (parseFloat(i.amount) || 0);
        services.add(i.service);
    });
    const labels = Object.keys(dataByMonth).sort();
    const colors = ['#fbbf24', '#38bdf8', '#f87171', '#fb923c', '#34d399', '#a78bfa', '#818cf8', '#f472b6', '#94a3b8'];
    const datasets = Array.from(services).map((srv, idx) => ({
        label: srv,
        data: labels.map(m => dataByMonth[m][srv] || 0),
        backgroundColor: colors[idx % colors.length],
        borderRadius: 3,
        maxBarThickness: 42
    }));

    STATE.charts.util = new Chart(ctx, {
        type: 'bar',
        data: { labels, datasets },
        options: getCleanChartOptions('₸', true, true)
    });
}

function renderUtilityServiceChart() {
    const ctx = document.getElementById('chartUtilityService');
    if (!ctx) return;
    const service = document.getElementById('util-chart-service')?.value || 'СК РЭК';
    const metric = document.getElementById('util-chart-metric')?.value || 'amount';

    const rows = (STATE.utilities?.readings || [])
        .filter(r => r.service === service)
        .sort((a, b) => String(a.date).localeCompare(String(b.date)));

    if (STATE.charts.utilService) STATE.charts.utilService.destroy();

    const labels = rows.map(r => r.date);
    let datasets = [];
    let unitSuffix = '₸';
    const fewPoints = labels.length <= 2;

    if (metric === 'consumption' && service === 'Кызылжар су') {
        unitSuffix = 'м³';
        datasets = [
            {
                label: 'Хол (м³)',
                data: rows.map(r => r.consumption_cold ?? null),
                borderColor: '#0ea5e9',
                backgroundColor: 'rgba(14,165,233,0.75)',
                borderRadius: 6,
                borderWidth: 2.5,
                pointRadius: 4,
                tension: 0.3
            },
            {
                label: 'Гор (м³)',
                data: rows.map(r => r.consumption_hot ?? null),
                borderColor: '#f43f5e',
                backgroundColor: 'rgba(244,63,94,0.75)',
                borderRadius: 6,
                borderWidth: 2.5,
                pointRadius: 4,
                tension: 0.3
            }
        ];
    } else if (metric === 'consumption') {
        unitSuffix = service === 'СК РЭК' ? 'кВт·ч' : 'м³';
        datasets = [{
            label: `Расход (${unitSuffix})`,
            data: rows.map(r => r.consumption ?? null),
            borderColor: '#f59e0b',
            backgroundColor: fewPoints ? 'rgba(245,158,11,0.75)' : 'rgba(245,158,11,0.16)',
            borderRadius: 6,
            borderWidth: 2.5,
            pointRadius: 4,
            fill: !fewPoints,
            tension: 0.3
        }];
    } else if (metric === 'effective_rate') {
        unitSuffix = '₸';
        datasets = [{
            label: 'Факт. тариф (₸/ед.)',
            data: rows.map(r => {
                const amt = parseFloat(r.amount) || 0;
                const cons = service === 'Кызылжар су'
                    ? ((parseFloat(r.consumption_cold) || 0) + (parseFloat(r.consumption_hot) || 0))
                    : (parseFloat(r.consumption) || 0);
                return cons > 0 ? Math.round((amt / cons) * 100) / 100 : null;
            }),
            borderColor: '#8b5cf6',
            backgroundColor: fewPoints ? 'rgba(139,92,246,0.75)' : 'rgba(139,92,246,0.16)',
            borderRadius: 6,
            borderWidth: 2.5,
            pointRadius: 4,
            fill: !fewPoints,
            tension: 0.3
        }];
    } else {
        unitSuffix = '₸';
        datasets = [{
            label: `${service}`,
            data: rows.map(r => parseFloat(r.amount) || 0),
            borderColor: '#2563eb',
            backgroundColor: fewPoints ? 'rgba(37,99,235,0.78)' : 'rgba(37,99,235,0.14)',
            borderRadius: 6,
            borderWidth: 2.5,
            pointRadius: 4,
            fill: !fewPoints,
            tension: 0.3
        }];
    }

    STATE.charts.utilService = new Chart(ctx, {
        type: fewPoints ? 'bar' : 'line',
        data: { labels, datasets },
        options: getCleanChartOptions(unitSuffix, false, false)
    });
}

async function handleUtilitySubmit(e) {
    e.preventDefault();
    const monthStr = document.getElementById('util-month').value;
    if (!monthStr) return alert('Выберите месяц');

    const tariff = getSelectedUtilityTariff();
    const tariffId = tariff ? tariff.id : null;

    // 1. Свет
    const prevLight = getLatestReadingBefore('СК РЭК', monthStr);
    const prevLightVal = prevLight && prevLight.reading ? parseFloat(prevLight.reading) : null;
    const curLightStr = document.getElementById('val-light-read')?.value;
    const curLight = curLightStr !== '' ? parseFloat(curLightStr) : null;
    const lightCons = (curLight !== null && prevLightVal !== null && curLight >= prevLightVal)
        ? Math.round((curLight - prevLightVal) * 100) / 100 : null;
    const lightRate = tariff ? (parseFloat(tariff.light_rate) || 0) : 0;
    const lightCalc = (lightCons !== null && lightRate > 0) ? Math.round(lightCons * lightRate) : null;
    const lightAmtEl = document.getElementById('val-light-amount');
    const lightAmt = parseFloat(lightAmtEl?.value) || 0;

    // 2. Вода
    const prevWater = getLatestReadingBefore('Кызылжар су', monthStr);
    const prevCold = (prevWater && prevWater.reading_cold !== null && prevWater.reading_cold !== undefined) ? parseFloat(prevWater.reading_cold) : null;
    const prevHot = (prevWater && prevWater.reading_hot !== null && prevWater.reading_hot !== undefined) ? parseFloat(prevWater.reading_hot) : null;
    const curColdStr = document.getElementById('val-water-cold')?.value;
    const curHotStr = document.getElementById('val-water-hot')?.value;
    const curCold = curColdStr !== '' ? parseFloat(curColdStr) : null;
    const curHot = curHotStr !== '' ? parseFloat(curHotStr) : null;
    const consCold = (curCold !== null && prevCold !== null && curCold >= prevCold) ? Math.round((curCold - prevCold) * 100) / 100 : null;
    const consHot = (curHot !== null && prevHot !== null && curHot >= prevHot) ? Math.round((curHot - prevHot) * 100) / 100 : null;
    const waterSupplyRate = tariff ? ((parseFloat(tariff.water_cold_rate) || 0) + (parseFloat(tariff.water_sewer_rate) || 0)) : 0;
    const waterCalc = (waterSupplyRate > 0 && (consCold !== null || consHot !== null))
        ? Math.round(((consCold || 0) + (consHot || 0)) * waterSupplyRate) : null;
    const waterAmtEl = document.getElementById('val-water-amount');
    const waterAmt = parseFloat(waterAmtEl?.value) || 0;

    // 3. Газ
    const prevGas = getLatestReadingBefore('Горгаз', monthStr);
    const prevGasVal = prevGas && prevGas.reading ? parseFloat(prevGas.reading) : null;
    const curGasStr = document.getElementById('val-gas-read')?.value;
    const curGas = (curGasStr !== undefined && curGasStr !== '') ? parseFloat(curGasStr) : null;
    const gasCons = (curGas !== null && prevGasVal !== null && curGas >= prevGasVal)
        ? Math.round((curGas - prevGasVal) * 100) / 100 : null;
    const gasRate = tariff ? (parseFloat(tariff.gas_rate) || 0) : 0;
    const gasCalc = (gasCons !== null && gasRate > 0) ? Math.round(gasCons * gasRate) : null;
    const gasAmtEl = document.getElementById('val-gas-amount');
    const gasAmt = parseFloat(gasAmtEl?.value) || 0;

    // 4. ПТС
    const heatingVal = parseFloat(document.getElementById('val-pts-heating')?.value) || 0;
    const waterHeatRate = tariff ? (parseFloat(tariff.water_hot_rate) || 0) : 0;
    const waterHeatCalc = (consHot !== null && waterHeatRate > 0) ? Math.round(consHot * waterHeatRate) : 0;
    const ptsCalc = (heatingVal > 0 || waterHeatCalc > 0) ? Math.round(heatingVal + waterHeatCalc) : null;
    const ptsAmtEl = document.getElementById('val-pts-amount');
    const ptsAmt = parseFloat(ptsAmtEl?.value) || 0;

    const items = [];
    if (curLight !== null || lightAmt > 0) {
        items.push({
            service: 'СК РЭК',
            reading: curLight,
            consumption: lightCons,
            tariff_price: lightRate || null,
            calculated_amount: lightCalc,
            amount: lightAmt,
            amount_is_manual: lightAmtEl?.dataset.manualOverride === '1' ? 1 : 0,
            comment: ''
        });
    }
    if (curCold !== null || curHot !== null || waterAmt > 0) {
        items.push({
            service: 'Кызылжар су',
            reading: 0,
            reading_cold: curCold,
            reading_hot: curHot,
            consumption_cold: consCold,
            consumption_hot: consHot,
            consumption: (consCold !== null || consHot !== null) ? Math.round(((consCold || 0) + (consHot || 0)) * 100) / 100 : null,
            tariff_price: waterSupplyRate || null,
            calculated_amount: waterCalc,
            amount: waterAmt,
            amount_is_manual: waterAmtEl?.dataset.manualOverride === '1' ? 1 : 0,
            comment: `Хол: ${curCold ?? '—'}, Гор: ${curHot ?? '—'}`
        });
    }
    if (curGas !== null || gasAmt > 0) {
        items.push({
            service: 'Горгаз',
            reading: curGas,
            consumption: gasCons,
            tariff_price: gasRate || null,
            calculated_amount: gasCalc,
            amount: gasAmt,
            amount_is_manual: gasAmtEl?.dataset.manualOverride === '1' ? 1 : 0,
            comment: ''
        });
    }
    if (heatingVal > 0 || ptsAmt > 0) {
        items.push({
            service: 'ПТС',
            reading: heatingVal,
            consumption: consHot,
            tariff_price: waterHeatRate || null,
            calculated_amount: ptsCalc,
            amount: ptsAmt,
            amount_is_manual: ptsAmtEl?.dataset.manualOverride === '1' ? 1 : 0,
            comment: heatingVal > 0 ? `Отопление: ${heatingVal}` : ''
        });
    }
    document.querySelectorAll('.util-fixed-input').forEach(inp => {
        const amount = parseFloat(inp.value) || 0;
        if (amount > 0) {
            items.push({
                service: inp.dataset.service,
                reading: 0,
                amount,
                calculated_amount: amount,
                amount_is_manual: 1,
                comment: ''
            });
        }
    });

    await API.utilities.action({ action: 'save_month', date: monthStr, tariffId, items });

    const autoNext = document.getElementById('util-auto-next')?.checked;
    const nextMonth = autoNext ? shiftMonthStr(monthStr, 1) : monthStr;
    await loadUtilities(nextMonth);
    document.getElementById('val-light-read')?.focus();
}

function handleUtilityTableClick(e) {
    const delBtn = e.target.closest('.js-util-del-month');
    if (delBtn) {
        e.stopPropagation();
        const m = delBtn.dataset.month;
        if (confirm(`Удалить всю квитанцию за ${m}?`)) {
            API.utilities.action({ action: 'delete_month', date: m }).then(() => loadUtilities());
        }
        return;
    }
    const row = e.target.closest('.js-util-row');
    if (row && row.dataset.month) {
        const monthEl = document.getElementById('util-month');
        if (monthEl) {
            monthEl.value = row.dataset.month;
            onUtilityMonthChanged(true);
        }
    }
}

function openUtilityTariffsModal() {
    const modal = document.getElementById('modal-utility-tariffs');
    resetUtilityTariffForm();
    renderUtilityTariffsList();
    modal.classList.remove('hidden');
    modal.classList.add('flex');
}

function resetUtilityTariffForm() {
    const form = document.getElementById('form-utility-tariff');
    if (!form) return;
    form.reset();
    form.id.value = '';
    document.getElementById('util-tariff-form-title').textContent = 'Новый тариф';
    const currentTariff = getSelectedUtilityTariff();
    if (currentTariff) {
        form.light_rate.value = currentTariff.light_rate || '';
        form.water_cold_rate.value = (parseFloat(currentTariff.water_cold_rate) || 0) + (parseFloat(currentTariff.water_sewer_rate) || 0) || '';
        form.water_hot_rate.value = currentTariff.water_hot_rate || '';
        form.gas_rate.value = currentTariff.gas_rate || '';
        UTIL_FIXED_SERVICES.forEach(s => {
            if (form[`fixed_${s}`]) form[`fixed_${s}`].value = currentTariff.fixed?.[s] ?? '';
        });
    }
    const curMonth = document.getElementById('util-month')?.value;
    if (curMonth) form.effective_from.value = curMonth;
}

function renderUtilityTariffsList() {
    const container = document.getElementById('util-tariffs-list');
    if (!container) return;
    const tariffs = STATE.utilities?.tariffs || [];
    if (!tariffs.length) {
        container.innerHTML = '<div class="text-center text-sm text-gray-400 py-8">Тарифов пока нет</div>';
        return;
    }
    container.innerHTML = tariffs.map(t => {
        const fixedSum = UTIL_FIXED_SERVICES.reduce((acc, s) => acc + (parseFloat(t.fixed?.[s]) || 0), 0);
        const waterRate = (parseFloat(t.water_cold_rate) || 0) + (parseFloat(t.water_sewer_rate) || 0);
        return `
            <div class="p-3.5 bg-white border border-gray-200 rounded-2xl space-y-1.5">
                <div class="flex justify-between items-start gap-2">
                    <div>
                        <div class="font-bold text-gray-900 text-sm">${escapeHtml(t.name)}</div>
                        <div class="text-[11px] text-gray-400">Действует с: <b>${escapeHtml(t.effective_from || '—')}</b></div>
                    </div>
                    <div class="flex gap-1.5">
                        <button type="button" class="js-edit-tariff px-2.5 py-1 bg-blue-50 hover:bg-blue-100 text-blue-600 rounded-lg text-xs font-bold" data-id="${t.id}">✎</button>
                        <button type="button" class="js-del-tariff px-2.5 py-1 bg-red-50 hover:bg-red-100 text-red-500 rounded-lg text-xs font-bold" data-id="${t.id}">×</button>
                    </div>
                </div>
                <div class="text-xs text-gray-600">
                    ⚡ ${t.light_rate} ₸ • 💧 ${waterRate} ₸ • 🔥 ГВС ${t.water_hot_rate} ₸ • 💨 Газ ${t.gas_rate || 0} ₸ • 📌 Фиксы: <b>${formatCurrency(fixedSum)}</b>
                </div>
            </div>
        `;
    }).join('');
}

async function handleUtilityTariffSubmit(e) {
    e.preventDefault();
    const raw = Object.fromEntries(new FormData(e.target).entries());
    const fixed = {};
    UTIL_FIXED_SERVICES.forEach(s => {
        fixed[s] = parseFloat(raw[`fixed_${s}`]) || 0;
    });
    await API.utilities.action({
        action: 'save_tariff',
        id: raw.id || null,
        name: raw.name,
        effective_from: raw.effective_from,
        light_rate: raw.light_rate,
        water_cold_rate: raw.water_cold_rate,
        water_hot_rate: raw.water_hot_rate,
        water_sewer_rate: 0,
        gas_rate: raw.gas_rate,
        fixed
    });
    await loadUtilities();
    renderUtilityTariffsList();
    resetUtilityTariffForm();
}

async function handleUtilityTariffsListClick(e) {
    const editBtn = e.target.closest('.js-edit-tariff');
    if (editBtn) {
        const t = (STATE.utilities?.tariffs || []).find(x => x.id == editBtn.dataset.id);
        if (!t) return;
        const form = document.getElementById('form-utility-tariff');
        form.id.value = t.id;
        form.name.value = t.name;
        form.effective_from.value = t.effective_from || '';
        form.light_rate.value = t.light_rate || 0;
        form.water_cold_rate.value = ((parseFloat(t.water_cold_rate) || 0) + (parseFloat(t.water_sewer_rate) || 0)) || 0;
        form.water_hot_rate.value = t.water_hot_rate || 0;
        form.gas_rate.value = t.gas_rate || 0;
        UTIL_FIXED_SERVICES.forEach(s => {
            if (form[`fixed_${s}`]) form[`fixed_${s}`].value = t.fixed?.[s] ?? 0;
        });
        document.getElementById('util-tariff-form-title').textContent = `Редактирование: ${t.name}`;
        return;
    }

    const delBtn = e.target.closest('.js-del-tariff');
    if (delBtn) {
        if (!confirm('Удалить этот профиль тарифа?')) return;
        await API.utilities.action({ action: 'delete_tariff', id: delBtn.dataset.id });
        await loadUtilities();
        renderUtilityTariffsList();
    }
}

window.deleteUtility = async (id) => {
    if(confirm('Удалить?')) { await API.utilities.action({ action: 'delete', id }); loadUtilities(); }
};

// --- STUDENTS (УЧЕНИКИ) ---
let STUDENTS_FILTER = 'active';

function setStudentsFilter(filter) {
    STUDENTS_FILTER = filter;
    const activeBtn = document.getElementById('btn-students-active');
    const archiveBtn = document.getElementById('btn-students-archive');
    if (activeBtn && archiveBtn) {
        activeBtn.className = filter === 'active'
            ? 'px-3 py-1.5 rounded-lg text-xs font-bold bg-blue-50 text-blue-600 transition'
            : 'px-3 py-1.5 rounded-lg text-xs font-bold text-gray-500 hover:bg-gray-50 transition';
        archiveBtn.className = filter === 'archive'
            ? 'px-3 py-1.5 rounded-lg text-xs font-bold bg-amber-50 text-amber-700 transition'
            : 'px-3 py-1.5 rounded-lg text-xs font-bold text-gray-500 hover:bg-gray-50 transition';
    }
    renderStudentsGrid();
}

function renderStudentsGrid() {
    const list = STATE.students || [];
    const activeList = list.filter(s => s.is_active !== 0);
    const archiveList = list.filter(s => s.is_active === 0);

    const activeCountEl = document.getElementById('students-active-count');
    const archiveCountEl = document.getElementById('students-archive-count');
    if (activeCountEl) activeCountEl.textContent = activeList.length;
    if (archiveCountEl) archiveCountEl.textContent = archiveList.length;

    const visible = STUDENTS_FILTER === 'archive' ? archiveList : activeList;
    const grid = document.getElementById('students-grid');
    if (!grid) return;

    if (!visible.length) {
        grid.innerHTML = `<div class="col-span-full text-center py-10 text-gray-400 text-sm">${
            STUDENTS_FILTER === 'archive' ? 'Архив пуст' : 'Активных учеников нет'
        }</div>`;
        return;
    }

    grid.innerHTML = visible.map(s => {
        const isSub = s.payment_mode === 'subscription';
        const left = parseInt(s.subscription_lessons_left) || 0;
        const total = parseInt(s.subscription_lessons_total) || 0;
        const subBadgeClass = left > 2
            ? 'bg-green-50 text-green-700 border-green-200'
            : (left > 0 ? 'bg-amber-50 text-amber-700 border-amber-200' : 'bg-red-50 text-red-600 border-red-200');

        return `
        <div class="bg-white p-5 rounded-2xl shadow-sm border ${s.is_active === 0 ? 'border-gray-200 opacity-85' : 'border-gray-100'} hover:shadow-md transition cursor-pointer relative flex flex-col justify-between gap-3" onclick="openStudentEdit(${s.id})">
            <div>
                <div class="flex justify-between items-start gap-2 mb-2">
                    <div class="flex items-center gap-2 min-w-0">
                        <h3 class="font-bold text-lg text-gray-900 truncate">${escapeHtml(s.name)}</h3>
                        ${s.is_active === 0 ? '<span class="text-[11px] bg-gray-100 text-gray-500 px-2 py-0.5 rounded font-bold shrink-0">Архив</span>' : ''}
                    </div>
                    <span class="text-xs bg-blue-50 text-blue-600 px-2 py-1 rounded font-bold shrink-0">${escapeHtml(s.subject)}</span>
                </div>

                <div class="mb-3 flex flex-wrap items-center gap-2">
                    ${isSub ? `
                        <span class="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-lg border font-bold ${subBadgeClass}">
                            🎟 Абонемент: ${left}${total ? ` / ${total}` : ''} ур.
                        </span>
                        ${left > 0 ? `<button type="button" onclick="event.stopPropagation(); useSubscriptionLesson(${s.id})" class="text-xs px-2 py-1 rounded-lg bg-purple-50 hover:bg-purple-100 text-purple-700 font-bold" title="Списать 1 проведённый урок">-1 ур.</button>` : ''}
                    ` : `
                        <span class="inline-flex items-center text-xs px-2.5 py-1 rounded-lg bg-gray-50 border border-gray-200 text-gray-600 font-bold">
                            💵 Разовые • ${formatCurrency(s.price || 4000)}
                        </span>
                    `}
                </div>

                <div class="text-sm text-gray-500 space-y-1">
                    <p>📍 ${escapeHtml(s.address || '—')}</p>
                    <p>📱 ${escapeHtml(s.phone || '—')}</p>
                    <p>👨 ${escapeHtml(s.parents || '—')} (${escapeHtml(s.parent_phone || '—')})</p>
                </div>
            </div>

            <div class="flex gap-2 pt-1">
                <button type="button" onclick="event.stopPropagation(); openStudentSubModal(${s.id})" class="flex-1 py-2 bg-purple-50 hover:bg-purple-100 text-purple-700 text-xs font-bold rounded-xl">💳 Абонемент</button>
                <button type="button" onclick="event.stopPropagation(); openStudentStats(${s.id})" class="flex-1 py-2 bg-gray-50 hover:bg-gray-100 text-gray-600 text-xs font-bold rounded-xl">📊 Статистика</button>
                ${s.is_active === 0
                    ? `<button type="button" onclick="event.stopPropagation(); toggleStudentArchive(${s.id}, true)" class="px-3 py-2 bg-green-50 hover:bg-green-100 text-green-700 text-xs font-bold rounded-xl" title="Вернуть в активные">♻️</button>`
                    : `<button type="button" onclick="event.stopPropagation(); toggleStudentArchive(${s.id}, false)" class="px-3 py-2 bg-amber-50 hover:bg-amber-100 text-amber-700 text-xs font-bold rounded-xl" title="Убрать в архив">📦</button>`
                }
            </div>
        </div>
    `}).join('');
}

async function loadStudents() {
    STATE.students = await API.students.getAll(true);
    renderStudentsGrid();
    loadDebts();
}

window.toggleStudentArchive = async (id, makeActive) => {
    if (!makeActive && !confirm('Убрать ученика в архив?')) return;
    await API.students.action({ action: 'toggle_active', id, is_active: makeActive ? 1 : 0 });
    await loadStudents();
};

window.useSubscriptionLesson = async (id) => {
    if (!confirm('Списать 1 урок с абонемента?')) return;
    const res = await API.students.action({ action: 'use_subscription_lesson', id });
    if (res && res.success === false) {
        alert('На абонементе не осталось уроков');
    }
    await Promise.all([loadStudents(), refreshFinanceData()]);
};

window.openStudentSubModal = (id) => {
    const s = (STATE.students || []).find(x => x.id === id);
    if (!s) return;
    const modal = document.getElementById('modal-student-sub');
    const form = document.getElementById('form-student-sub');
    form.reset();
    const defaultLessons = parseInt(s.subscription_lessons_total) || (parseInt(s.lessons_per_week) ? parseInt(s.lessons_per_week) * 4 : 8);
    const defaultAmount = parseFloat(s.subscription_price) || (defaultLessons * (parseFloat(s.price) || 4000));

    document.getElementById('sub-modal-title').textContent = `🎟 Абонемент: ${s.name}`;
    form.id.value = s.id;
    form.lessonsCount.value = defaultLessons;
    form.amount.value = defaultAmount;
    form.date.value = formatDateISO(new Date());
    form.comment.value = `Абонемент (${defaultLessons} ур.)`;

    modal.classList.remove('hidden');
    modal.classList.add('flex');
};

async function handleStudentSubSubmit(e) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.target).entries());
    await API.students.action({ action: 'buy_subscription', ...data });
    closeAllModals();
    await Promise.all([loadStudents(), refreshFinanceData()]);
}

window.openStudentModal = () => {
    document.getElementById('modal-student').classList.remove('hidden');
    document.getElementById('modal-student').classList.add('flex');
    const form = document.getElementById('form-student');
    form.reset();
    form.id.value = '';
    form.payment_mode.value = 'single';
    form.is_active.checked = true;
    document.getElementById('student-sub-fields')?.classList.add('hidden');
    document.getElementById('btn-delete-student').classList.add('hidden');
};

window.openStudentEdit = async (id) => {
    document.getElementById('modal-student').classList.remove('hidden');
    document.getElementById('modal-student').classList.add('flex');
    const form = document.getElementById('form-student');
    form.reset();

    const list = STATE.students?.length ? STATE.students : await API.students.getAll(true);
    const s = list.find(x => x.id === id);
    if(s) {
        form.id.value = s.id;
        form.name.value = s.name;
        form.subject.value = s.subject;
        form.phone.value = s.phone || '';
        form.parents.value = s.parents || '';
        form.parent_phone.value = s.parent_phone || '';
        document.querySelectorAll('input[name="weekdays"]').forEach(cb => cb.checked = false);
        if (s.schedule_days) {
            const days = s.schedule_days.split(',').map(d => d.trim());
            document.querySelectorAll('input[name="weekdays"]').forEach(cb => {
                cb.checked = days.includes(cb.value);
            });
        }
        form.address.value = s.address || '';
        form.notes.value = s.notes || '';
        form.school.value = s.school || '';
        form.grade.value = s.grade || '';
        form.lessons_per_week.value = s.lessons_per_week || 0;
        form.price.value = s.price || 4000;
        form.payment_mode.value = s.payment_mode || 'single';
        form.subscription_lessons_total.value = s.subscription_lessons_total || 0;
        form.subscription_lessons_left.value = s.subscription_lessons_left || 0;
        form.subscription_price.value = s.subscription_price || 0;
        form.is_active.checked = s.is_active !== 0;
        document.getElementById('student-sub-fields')?.classList.toggle('hidden', form.payment_mode.value !== 'subscription');
        document.getElementById('btn-delete-student').classList.remove('hidden');
    } else {
        form.id.value = '';
        document.getElementById('student-sub-fields')?.classList.add('hidden');
        document.getElementById('btn-delete-student').classList.add('hidden');
    }
};

window.openStudentStats = async (id) => {
    const modal = document.getElementById('modal-student-stats');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    
    // Получаем данные (API.students.getStats возвращает JSON объект)
    const data = await API.students.getStats(id); 
    const s = data.student;
    const txs = data.transactions || [];
    const lessonHistory = data.lessonHistory || [];
    const subLessons = lessonHistory.filter(h => h.status === 'completed_subscription');
    const singleTxs = txs.filter(t => t.lesson_type !== 'subscription');

    document.getElementById('stats-title').textContent = `Статистика: ${s.name}`;
    const subInfoEl = document.getElementById('stats-sub-info');
    if (subInfoEl) {
        if (s.payment_mode === 'subscription') {
            subInfoEl.classList.remove('hidden');
            subInfoEl.textContent = `🎟 Абонемент: осталось ${s.subscription_lessons_left || 0} из ${s.subscription_lessons_total || 0} ур. • Тариф: ${formatCurrency(s.subscription_price || 0)}`;
        } else {
            subInfoEl.classList.add('hidden');
        }
    }
    
    // 1. Итоговые цифры
    const total = txs.reduce((a,b)=>a+b.amount,0);
    document.getElementById('stats-total').textContent = formatCurrency(total);
    document.getElementById('stats-count').textContent = singleTxs.length + subLessons.length;
    
    // 2. Расчет ПЛАНА на текущий месяц
    const now = new Date();
    const currentMonthKey = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}`;
    const fact = singleTxs.filter(t => t.date.startsWith(currentMonthKey)).length
        + subLessons.filter(h => String(h.date || '').startsWith(currentMonthKey)).length;
    
    let plan = 0;
    if (s.schedule_days && s.schedule_days.trim() !== '') {
        const targetDays = s.schedule_days.split(',').map(Number);
        const year = now.getFullYear();
        const month = now.getMonth(); 
        const daysInMonth = new Date(year, month + 1, 0).getDate();
        for (let d = 1; d <= daysInMonth; d++) {
            let dayOfWeek = new Date(year, month, d).getDay();
            if (dayOfWeek === 0) dayOfWeek = 7;
            if (targetDays.includes(dayOfWeek)) plan++;
        }
    } else {
        plan = (s.lessons_per_week || 0) * 4;
    }
    
    // 3. Отрисовка графика (Столбики по месяцам)
    const ctx = document.getElementById('studentChart');
    if(STATE.charts.student) STATE.charts.student.destroy();
    
    const months = {};
    txs.forEach(t => {
        const k = t.date.substr(0,7); // YYYY-MM
        months[k] = (months[k]||0) + t.amount;
    });
    const sortedMonthKeys = Object.keys(months).sort();
    
    STATE.charts.student = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: sortedMonthKeys,
            datasets: [{ label: 'Оплаты', data: sortedMonthKeys.map(k => months[k]), backgroundColor: '#3b82f6' }]
        },
        options: { responsive: true, maintainAspectRatio: false }
    });
    
    // 4. Объединенная история оплат, абонемента и отмен
    const cancelReasonMap = {
        cancelled_agreed: 'Согласовано',
        cancelled_teacher: 'Учитель отменил',
        cancelled_student: 'Ученик отменил'
    };
    const cancelledLessons = lessonHistory.filter(h => String(h.status || '').startsWith('cancelled_'));
    const historyItems = [
        ...txs.map(t => ({
            date: t.date,
            label: t.lesson_type === 'subscription' ? `🎟 ${t.comment || 'Абонемент'}` : `💵 ${t.comment || 'Урок'}`,
            value: `+${formatCurrency(t.amount)}`,
            cls: 'text-green-600'
        })),
        ...subLessons.map(h => ({
            date: h.date,
            label: `✅ Проведён по абонементу`,
            value: '-1 ур.',
            cls: 'text-purple-600'
        })),
        ...cancelledLessons.map(h => ({
            date: h.date,
            label: `❌ Отмена (${cancelReasonMap[h.status] || h.reason || 'отменён'})`,
            value: h.lost_income ? `-${formatCurrency(h.lost_income)}` : 'отмена',
            cls: 'text-red-500'
        }))
    ].sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 20);

    document.getElementById('stats-history').innerHTML = historyItems.map(item => `
        <div class="flex justify-between border-b pb-1 text-xs gap-2">
            <span class="text-gray-400 shrink-0">${String(item.date || '').split('T')[0]}</span>
            <span class="truncate flex-1 text-gray-700">${escapeHtml(item.label)}</span>
            <span class="font-bold shrink-0 ${item.cls}">${item.value}</span>
        </div>
    `).join('') || '<div class="text-xs text-gray-400">История пуста</div>';
};

async function handleStudentSubmit(e) {
    e.preventDefault();
    const form = e.target;
    const data = Object.fromEntries(new FormData(form).entries());
    data.schedule_days = Array.from(form.querySelectorAll('input[name="weekdays"]:checked'))
        .map(cb => cb.value)
        .join(',');
    data.is_active = form.is_active.checked ? 1 : 0;
    const action = data.id ? 'edit' : 'add';
    await API.students.action({ action, ...data });
    closeAllModals();
    loadStudents();
}
async function deleteStudent() {
    const id = document.getElementById('form-student').id.value;
    if(confirm('Удалить?')) {
        await API.students.action({ action: 'delete', id });
        closeAllModals();
        loadStudents();
    }
}

async function deleteTransaction(id) {
    try {
        const res = await fetch('/budzet/transactions/delete', { 
            method: 'POST',
            headers: {'Content-Type': 'application/json', 'X-User-Id': API.getUserId()},
            body: JSON.stringify({ id })
        });
        
        if(res.ok) {
            await refreshFinanceData();
        } else {
            const err = await res.json();
            alert('Ошибка удаления: ' + (err.error || 'Неизвестная ошибка'));
        }
    } catch(e) { console.error(e); }
}

// --- SHOPPING (ПОКУПКИ) ---
async function loadShopping() {
    // 1. Сохраняем в стейт, чтобы потом достать данные для редактирования
    STATE.shopping = await API.shopping.getAll();
    const list = STATE.shopping;

    const render = (type, elId) => {
        const items = list.filter(i => i.type === type && !i.is_bought);
        document.getElementById(elId).innerHTML = items.length ? items.map(i => `
            <div class="flex items-center justify-between p-2 bg-white border border-gray-100 rounded-xl" data-id="${i.id}">
                <div class="flex items-center gap-2 overflow-hidden">
                    <input type="checkbox" class="w-4 h-4 text-blue-600 rounded cursor-pointer shrink-0">
                    <div class="flex flex-col min-w-0">
                        <div class="flex items-center gap-1">
                            ${i.url ? `<a href="${i.url}" target="_blank" class="text-blue-500 hover:text-blue-700" title="Ссылка">🔗</a>` : ''}
                            <span class="text-sm font-medium truncate">${i.title}</span>
                        </div>
                        ${i.price_estimate ? `<span class="text-xs text-green-600 font-bold">~${i.price_estimate}</span>` : ''}
                    </div>
                </div>
                <div class="flex gap-2 shrink-0">
                    <button class="js-edit-shop text-blue-300 hover:text-blue-500 text-lg font-bold">✎</button>
                    <button class="js-del-shop text-gray-300 hover:text-red-500 text-lg font-bold">×</button>
                </div>
            </div>
        `).join('') : '<div class="text-center text-xs text-gray-400 py-2 italic">Пусто</div>';
        
        new Sortable(document.getElementById(elId), { animation: 150 });
    };
    render('buy', 'list-buy'); 
    render('market', 'list-market'); 
    render('wish', 'list-wish');
    
    // Обновляем счетчики
    document.getElementById('count-buy').textContent = list.filter(i => i.type === 'buy' && !i.is_bought).length;
    document.getElementById('count-market').textContent = list.filter(i => i.type === 'market' && !i.is_bought).length;
    document.getElementById('count-wish').textContent = list.filter(i => i.type === 'wish' && !i.is_bought).length;
}

async function handleShoppingSubmit(e) {
    e.preventDefault();
    await API.shopping.action({ action: 'add', ...Object.fromEntries(new FormData(e.target).entries()) });
    e.target.reset();
    loadShopping();
}
async function handleShoppingClick(e) {
    const div = e.target.closest('[data-id]');
    if(!div) return;
    const id = div.dataset.id;
    if(e.target.type === 'checkbox') {
        setTimeout(async () => {
            await API.shopping.action({ action: 'status', id, status: 'bought' });
            loadShopping();
        }, 200);
    }
    if(e.target.classList.contains('js-del-shop')) {
        if(confirm('Удалить?')) { await API.shopping.action({ action: 'status', id, status: 'deleted' }); loadShopping(); }
    }
    if (e.target.classList.contains('js-edit-shop')) {
        openShoppingEdit(id);
    }
}

// --- TODOS (ДЕЛА) ---
function setTodoFilter(filter) {
    CURRENT_TODO_FILTER = filter;
    ['urgent', 'medium', 'later'].forEach(f => {
        const btn = document.getElementById(`tf-${f}`);
        if(f === filter) btn.className = "flex-1 py-1 text-xs font-bold rounded-lg bg-white shadow-sm text-blue-600 border border-blue-100";
        else btn.className = "flex-1 py-1 text-xs font-bold text-gray-500 hover:bg-white";
    });
    loadTodos();
}

// 1. Обновляем отрисовку (теперь с выпадашкой)
async function loadTodos() {
    const list = await API.todos.getAll();
    const active = list.filter(t => !t.is_done);
    document.getElementById('todo-count').textContent = active.length;
    
    // Сортировка: Срочно -> Средне -> Позже
    const weights = { urgent: 3, medium: 2, later: 1 };
    active.sort((a,b) => weights[b.period||'urgent'] - weights[a.period||'urgent']);
    
    const filtered = active.filter(t => (t.period || 'urgent') === CURRENT_TODO_FILTER);

    document.getElementById('todo-list').innerHTML = filtered.map(t => {
        const p = t.period || 'urgent';
        return `
        <div class="flex items-start gap-2 p-2 bg-gray-50 rounded-lg group hover:bg-white hover:shadow-sm border border-transparent hover:border-gray-200 transition">
            
            <input type="checkbox" class="js-check-todo mt-1.5 w-4 h-4 text-gray-800 rounded cursor-pointer" data-id="${t.id}">
            
            <div class="flex-1 text-sm text-gray-700 leading-snug pt-0.5">
                ${t.text}
            </div>

            <select class="js-change-period bg-transparent outline-none cursor-pointer text-lg appearance-none text-center w-8 hover:scale-110 transition" data-id="${t.id}" title="Изменить важность">
                <option value="urgent" ${p === 'urgent' ? 'selected' : ''}>🔥</option>
                <option value="medium" ${p === 'medium' ? 'selected' : ''}>⚡</option>
                <option value="later"  ${p === 'later'  ? 'selected' : ''}>💤</option>
            </select>

            <button class="js-del-todo text-gray-300 hover:text-red-500 opacity-0 group-hover:opacity-100 px-1 font-bold" data-id="${t.id}">×</button>
        </div>
    `}).join('') || '<div class="text-center text-xs text-gray-400 py-4">Нет задач</div>';
}
async function handleTodoSubmit(e) {
    e.preventDefault();
    const text = document.getElementById('todo-input').value;
    const period = document.getElementById('todo-period-select').value;
    if(!text) return;
    await API.todos.action({ action: 'add', text, period });
    document.getElementById('todo-input').value = '';
    loadTodos();
}
// 2. Добавляем обработку клика по огоньку в handleTodoClick
async function handleTodoClick(e) {
    const id = e.target.dataset.id;

    // Выполнение
    if (e.target.classList.contains('js-check-todo')) {
        await API.todos.action({ action: 'toggle', id, status: 1 });
        loadTodos();
    }
    // Удаление
    if (e.target.classList.contains('js-del-todo')) {
        if(confirm('Удалить?')) { await API.todos.action({ action: 'delete', id }); loadTodos(); }
    }

    // 🔥 Смена приоритета (Новая логика)
    const periodBtn = e.target.closest('.js-cycle-period');
    if (periodBtn) {
        const current = periodBtn.dataset.period;
        const nextMap = { 'urgent': 'medium', 'medium': 'later', 'later': 'urgent' };
        const next = nextMap[current] || 'urgent';

        // Обновляем UI мгновенно (для отзывчивости), потом запрос
        periodBtn.textContent = { urgent: '🔥', medium: '⚡', later: '💤' }[next];
        
        await API.todos.action({ action: 'update_period', id: periodBtn.dataset.id, period: next });
        loadTodos(); // Перерисовываем, чтобы задача улетела в нужную вкладку
    }
}

// --- TRASH & SNOW & ADMIN ---
async function openTrash() {
    const list = await API.trash.getAll();
    document.getElementById('trash-list').innerHTML = list.map(i => `
        <div class="flex justify-between p-3 bg-gray-50 rounded-xl">
            <span class="text-sm line-through text-gray-500">${i.title}</span>
            <button class="text-green-600 text-xs font-bold js-restore" data-type="${i.type}" data-id="${i.id}">Вернуть</button>
        </div>
    `).join('');
    document.getElementById('modal-trash').classList.remove('hidden');
    document.getElementById('modal-trash').classList.add('flex');
}
async function handleTrashClick(e) {
    if(e.target.classList.contains('js-restore')) {
        await API.trash.restore(e.target.dataset.type, e.target.dataset.id);
        openTrash();
        loadTodos();
        loadShopping();
    }
}

function initSnowToggle() {
    const btn = document.getElementById('snow-toggle-btn');
    if(!btn) return;
    let on = localStorage.getItem('isSnowing') !== 'false';
    
    const update = () => {
        document.getElementById('snow-container').style.display = on ? 'block' : 'none';
        btn.textContent = on ? '❄️ Вкл' : '❄️ Выкл';
        btn.className = `h-[42px] w-[130px] rounded-xl text-xs font-bold border transition ${on ? 'bg-blue-50 border-blue-200 text-blue-600' : 'bg-white border-gray-200 text-gray-400'}`;
    };
    
    update();
    btn.addEventListener('click', () => { on = !on; localStorage.setItem('isSnowing', on); update(); });

    // Animation
    if(!document.getElementById('snow-style')) {
        const style = document.createElement('style');
        style.id = 'snow-style';
        style.innerHTML = `@keyframes fall { to { transform: translateY(110vh) rotate(360deg); } }`;
        document.head.appendChild(style);
    }
    
    setInterval(() => {
        if(!on) return;
        const container = document.getElementById('snow-container');
        if(!container || container.style.display === 'none') return;
        
        const s = document.createElement('div');
        s.innerHTML = '❄';
        s.style.cssText = `position:absolute;top:-20px;left:${Math.random()*100}%;font-size:${Math.random()*10+10}px;opacity:${Math.random()*0.5+0.3};color:#dbeafe;animation:fall ${Math.random()*3+2}s linear forwards;pointer-events:none;`;
        container.appendChild(s);
        setTimeout(() => s.remove(), 5000);
    }, 200);
}

// --- АДМИНКА ---

async function loadAdmin() {
    try {
        // Загружаем юзеров, статистику и долги параллельно
        const [users, avgStats, allStats, adminDebts] = await Promise.all([
            API.system.getUsers(),
            API.usage.getAverageStats('', '', ''), // type, startDate, endDate
            API.usage.getAllStats('', '', ''), // type, startDate, endDate
            API.system.getAdminDebts().catch(() => [])
        ]);

        const container = document.getElementById('admin-users-list');
        container.innerHTML = '';

        // 1. Блок Статистики использования
        const statsHtml = `
            <div class="bg-white p-6 rounded-3xl shadow-sm border border-gray-100 mb-8">
                <h2 class="text-xl font-bold mb-4 text-gray-800">📊 Статистика использования функций</h2>
                <div class="mb-4 flex flex-wrap gap-4">
                    <select id="stats-filter-type" class="border border-gray-200 rounded-xl p-2">
                        <option value="">Все типы</option>
                        <option value="web">Веб-сайт</option>
                        <option value="bot">Бот</option>
                    </select>
                    <select id="stats-filter-user" class="border border-gray-200 rounded-xl p-2">
                        <option value="">Средние по всем пользователям</option>
                        ${[...new Set(allStats.map(s => s.first_name))].map(name => `<option value="${name}">${name}</option>`).join('')}
                    </select>
                    <input type="date" id="stats-start-date" class="border border-gray-200 rounded-xl p-2" placeholder="От даты">
                    <input type="date" id="stats-end-date" class="border border-gray-200 rounded-xl p-2" placeholder="До даты">
                    <button id="stats-refresh" class="bg-blue-600 text-white px-4 py-2 rounded-xl font-bold">Обновить</button>
                </div>
                <div id="stats-container" class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    ${renderUsageStats(avgStats, allStats, '', '')}
                </div>
            </div>
        `;

        // 2. Блок Долгов по оплате (удаление без отмены урока и без начисления денег)
        const debtsHtml = `
            <div class="bg-white p-6 rounded-3xl shadow-sm border border-gray-100 mb-8">
                <div class="flex justify-between items-center mb-4">
                    <div>
                        <h2 class="text-xl font-bold text-gray-800">⚠️ Долги по оплате</h2>
                        <p class="text-xs text-gray-400 mt-0.5">Удаление убирает запись о долге без удаления урока из календаря и без начисления оплаты</p>
                    </div>
                    <span class="text-xs font-bold px-2.5 py-1 rounded-lg ${adminDebts.length ? 'bg-red-50 text-red-600' : 'bg-gray-100 text-gray-500'}">${adminDebts.length}</span>
                </div>
                ${adminDebts.length ? `
                    <div class="space-y-2">
                        ${adminDebts.map(d => `
                            <div class="flex flex-wrap justify-between items-center gap-3 p-3 bg-gray-50 rounded-xl border border-gray-100">
                                <div>
                                    <div class="font-bold text-gray-900 text-sm">${escapeHtml(d.student_name)} <span class="text-xs font-normal text-gray-500">(${escapeHtml(d.subject || 'Урок')})</span></div>
                                    <div class="text-xs text-gray-400">${d.date ? new Date(d.date).toLocaleDateString() : ''}${d.first_name ? ` • ${escapeHtml(d.first_name)}` : ''}</div>
                                </div>
                                <div class="flex items-center gap-3">
                                    <span class="font-bold text-red-600 text-sm">${formatCurrency(d.amount)}</span>
                                    <button type="button" class="js-admin-del-debt px-3 py-1.5 bg-red-50 hover:bg-red-100 text-red-600 rounded-lg text-xs font-bold transition" data-id="${d.id}">🗑 Удалить</button>
                                </div>
                            </div>
                        `).join('')}
                    </div>
                ` : '<div class="text-sm text-gray-400 py-2">Неоплаченных долгов нет</div>'}
            </div>
        `;

        // 3. Таблица пользователей
        const usersHtml = `
            <div class="flex justify-between items-center mb-4">
                <h2 class="text-xl font-bold">Пользователи</h2>
                <button onclick="loadAdmin()" class="text-blue-600 hover:text-blue-800 text-sm font-bold">↻ Обновить</button>
            </div>
            <div class="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden mb-8">
                <table class="w-full text-left text-sm text-gray-600">
                    <thead class="bg-gray-50 border-b border-gray-100">
                        <tr>
                            <th class="py-3 px-4 font-bold text-gray-500">Пользователь</th>
                            <th class="py-3 px-4 font-bold text-gray-500">Роль / ID</th>
                            <th class="py-3 px-4 font-bold text-gray-500">Доступные модули</th>
                        </tr>
                    </thead>
                    <tbody class="divide-y divide-gray-100">
                        ${users.map(u => renderUserRow(u)).join('')}
                    </tbody>
                </table>
            </div>
        `;

        container.innerHTML = usersHtml + debtsHtml + statsHtml;

        container.querySelectorAll('.js-admin-del-debt').forEach(btn => {
            btn.addEventListener('click', async () => {
                if (!confirm('Удалить этот долг? Событие в календаре останется, деньги начислены не будут.')) return;
                try {
                    await API.system.deleteAdminDebt(btn.dataset.id);
                    await Promise.all([loadAdmin(), loadDebts()]);
                } catch (e) {
                    console.error('Delete debt error:', e);
                    alert('Ошибка удаления долга');
                }
            });
        });

        // Обработчики фильтров статистики
        const updateStats = async () => {
            const type = document.getElementById('stats-filter-type').value;
            const user = document.getElementById('stats-filter-user').value;
            const startDate = document.getElementById('stats-start-date').value;
            const endDate = document.getElementById('stats-end-date').value;

            try {
                const [newAvgStats, newAllStats] = await Promise.all([
                    API.usage.getAverageStats(type, startDate, endDate),
                    API.usage.getAllStats(type, startDate, endDate)
                ]);
                document.getElementById('stats-container').innerHTML = renderUsageStats(newAvgStats, newAllStats, user, type);
            } catch (e) {
                console.error('Error updating stats:', e);
            }
        };

        document.getElementById('stats-filter-type').addEventListener('change', updateStats);
        document.getElementById('stats-filter-user').addEventListener('change', updateStats);
        document.getElementById('stats-start-date').addEventListener('change', updateStats);
        document.getElementById('stats-end-date').addEventListener('change', updateStats);
        document.getElementById('stats-refresh').addEventListener('click', updateStats);

    } catch(e) { console.error('Admin Load Error:', e); }
}

// Функция сохранения настройки
window.saveConf = async (key) => {
    const val = document.getElementById(`conf-${key.replace('_','-')}`).value;
    try {
        await API.system.saveSetting(key, val);
        alert('Настройка сохранена!');
    } catch(e) { alert('Ошибка сохранения'); }
};

function renderUserRow(u) {
    const userMods = (u.modules || '').split(',').map(m => m.trim()).filter(Boolean);

    // Генерируем галочки (теперь модули можно отключать в том числе и админу)
    const checkboxes = ALL_MODULES.map(mod => {
        const isChecked = userMods.includes(mod) || userMods.includes('all');

        return `
            <label class="inline-flex items-center mr-3 mb-1 cursor-pointer">
                <input type="checkbox" 
                       class="form-checkbox h-4 w-4 text-blue-600 rounded border-gray-300 focus:ring-blue-500" 
                       ${isChecked ? 'checked' : ''} 
                       onchange="toggleUserModule(${u.telegram_id}, '${mod}', this.checked)">
                <span class="ml-1.5 text-xs text-gray-700 capitalize">${mod}</span>
            </label>
        `;
    }).join('');

    return `
        <tr class="hover:bg-gray-50 transition">
            <td class="py-3 px-4">
                <div class="font-bold text-gray-900">${escapeHtml(u.first_name || 'Без имени')}</div>
                <div class="text-xs text-gray-400">TG: ${u.telegram_id}</div>
            </td>
            <td class="py-3 px-4">
                <span class="px-2 py-1 rounded text-xs font-bold ${u.role === 'admin' ? 'bg-purple-100 text-purple-700' : 'bg-gray-100 text-gray-600'}">
                    ${u.role}
                </span>
            </td>
            <td class="py-3 px-4">
                <div class="flex flex-wrap max-w-md">
                    ${checkboxes}
                </div>
            </td>
        </tr>
    `;
}

// Глобальная функция для переключения (чтобы работала из HTML)
window.toggleUserModule = async (tgId, moduleName, isChecked) => {
    try {
        const users = await API.system.getUsers();
        const user = users.find(u => u.telegram_id === tgId);
        if (!user) return;

        let currentModules = (user.modules || '').split(',').map(m => m.trim()).filter(Boolean);
        if (currentModules.includes('all')) {
            currentModules = [...ALL_MODULES];
        }

        if (isChecked) {
            if (!currentModules.includes(moduleName)) currentModules.push(moduleName);
        } else {
            currentModules = currentModules.filter(m => m !== moduleName);
        }

        const updatedStr = currentModules.join(',');
        await API.system.updateModules(tgId, updatedStr);

        // Если меняли права текущему пользователю — сразу обновляем интерфейс
        const myTgId = STATE.me?.telegram_id || API.getUserId();
        if (tgId === myTgId) {
            STATE.me.modules = updatedStr;
            applyModules(updatedStr, STATE.me.role);
        }
    } catch (e) {
        console.error(e);
        alert('Ошибка обновления прав');
        loadAdmin(); // Откат при ошибке
    }
};

window.loadAdmin = loadAdmin; // Экспорт в глобальную область

// --- COMMON HELPERS ---
function closeAllModals() {
    document.querySelectorAll('[id^="modal-"]').forEach(m => {
        m.classList.add('hidden');
        m.classList.remove('flex');
    });
}

function renderBalances(balances) {
    document.getElementById('deposit-list').innerHTML = Object.entries(balances).map(([k,v]) => `
        <div class="flex justify-between p-2 bg-gray-50 rounded-xl">
            <span class="text-sm font-medium text-gray-700">${k}</span>
            <span class="text-sm font-bold text-gray-900">${formatCurrency(v)}</span>
        </div>
    `).join('');
}

function escapeHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function getCategoriesForType(type) {
    if (type === 'income') {
        return STATE.categoriesByType.income?.length
            ? STATE.categoriesByType.income
            : DEFAULT_INCOME_CATEGORIES;
    }
    if (type === 'expense') {
        return STATE.categoriesByType.expense?.length
            ? STATE.categoriesByType.expense
            : STATE.categories;
    }
    return STATE.categories;
}

// Обновленная функция для заполнения селекта категорий с учетом типа транзакции
function fillCategorySelects(type = null) {
    // Если тип не указан, обновляем список категорий для глобального фильтра
    if (!type || type === 'ALL') {
        const filterSelect = document.getElementById('filter-category');
        if (filterSelect) {
            const txCats = STATE.transactions.map(t => t.category).filter(Boolean);
            const allFilterCats = [...new Set([...STATE.categories, ...txCats])].sort();
            const opts = allFilterCats.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
            filterSelect.innerHTML = '<option value="ALL">Все категории</option>' + opts;
        }
    }

    // Для модального окна редактирования/добавления транзакции
    const categorySelect = document.querySelector('#form-tx select[name="category"]');
    if (categorySelect) {
        const categories = getCategoriesForType(type);
        categorySelect.innerHTML = categories.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
    }
}

function renderTable(data) {
    document.getElementById('table-body').innerHTML = data.slice(0, 100).map(t => `
        <tr class="border-b hover:bg-gray-50">
            <td class="p-3 text-sm whitespace-nowrap">${new Date(t.date).toLocaleDateString()}</td>
            <td class="p-3 text-sm font-bold text-gray-800">
                ${escapeHtml(t.category)}
                ${t.receipt_id && t.has_receipt_photo ? `<button type="button" class="js-view-receipt ml-1 text-blue-500 hover:text-blue-700" data-receipt-id="${t.receipt_id}" title="Фото чека">🧾</button>` : ''}
            </td>
            
            <td class="p-3 text-xs text-blue-600 font-medium">${escapeHtml(t.tag || '-')}</td>
            
            <td class="p-3 text-xs text-gray-500 max-w-[150px] truncate">${escapeHtml(t.comment || '')}</td>
            <td class="p-3 text-sm font-bold text-right ${t.type==='income'?'text-green-600':(t.type==='expense'?'text-red-600':'text-gray-600')}">
                ${formatCurrency(t.amount)}
            </td>
            <td class="p-3 text-right whitespace-nowrap">
                <button class="js-edit-tx text-blue-600 font-bold px-2 hover:bg-blue-50 rounded" data-id="${t.id}">✎</button>
                <button class="js-del-tx text-red-500 font-bold px-2 hover:bg-red-50 rounded" data-id="${t.id}">×</button>
            </td>
        </tr>
    `).join('');
}



function openTxModal(tx = null) {
    const modal = document.getElementById('modal-tx');
    const form = document.getElementById('form-tx');
    const receiptBox = document.getElementById('tx-receipt-preview');
    const imgWrap = document.getElementById('tx-receipt-img-wrap');
    const imgEl = document.getElementById('tx-receipt-img');
    const errEl = document.getElementById('tx-receipt-error');
    const toggleBtn = document.getElementById('btn-toggle-tx-receipt');

    form.reset();
    if (receiptBox) receiptBox.classList.add('hidden');
    if (imgWrap) imgWrap.classList.add('hidden');
    if (errEl) errEl.classList.add('hidden');
    if (imgEl) {
        imgEl.removeAttribute('src');
        imgEl.dataset.receiptId = '';
    }
    if (toggleBtn) toggleBtn.textContent = 'Показать фото';

    if(tx) {
        form.id.value = tx.id;
        form.date.value = tx.date.split('T')[0];
        form.type.value = tx.type;
        form.amount.value = tx.amount;
        // Заполняем категории в зависимости от типа транзакции
        fillCategorySelects(tx.type);
        if (tx.category && !Array.from(form.category.options).some(opt => opt.value === tx.category)) {
            const opt = document.createElement('option');
            opt.value = tx.category;
            opt.textContent = tx.category;
            form.category.appendChild(opt);
        }
        form.category.value = tx.category;
        form.tag.value = tx.tag || '';
        form.comment.value = tx.comment || '';

        if (tx.receipt_id && tx.has_receipt_photo && receiptBox) {
            receiptBox.classList.remove('hidden');
            const metaParts = [`🧾 Чек #${tx.receipt_id}`];
            if (tx.receipt_shop) metaParts.push(tx.receipt_shop);
            if (tx.receipt_date) metaParts.push(tx.receipt_date);
            document.getElementById('tx-receipt-meta').textContent = metaParts.join(' • ');
            if (imgEl) imgEl.dataset.receiptId = tx.receipt_id;
        }
    } else {
        form.id.value = '';
        form.date.value = formatDateISO(new Date());
        // Заполняем категории под выбранный по умолчанию тип (expense)
        fillCategorySelects(form.type.value);
    }
    modal.classList.remove('hidden');
    modal.classList.add('flex');
}

// --- ТРАТЫ ИЗ БУДУЩЕГО И ФОТО ЧЕКОВ ---
function updateFutureTxBadge() {
    const today = formatDateISO(new Date());
    const count = STATE.transactions.filter(t => String(t.date || '').slice(0, 10) > today).length;
    const badge = document.getElementById('future-tx-count');
    const btn = document.getElementById('btn-open-future-tx');
    if (badge) {
        badge.textContent = count;
        badge.className = count > 0
            ? 'bg-amber-500 text-white px-1.5 py-0.5 rounded-md text-[11px] font-extrabold'
            : 'bg-gray-100 text-gray-600 px-1.5 py-0.5 rounded-md text-[11px]';
    }
    if (btn) {
        btn.className = count > 0
            ? 'h-[42px] px-4 bg-amber-50 border border-amber-200 text-amber-800 hover:bg-amber-100 rounded-xl text-xs font-bold flex items-center gap-1.5 transition'
            : 'h-[42px] px-4 bg-white border border-gray-200 text-gray-600 hover:text-amber-600 rounded-xl text-xs font-bold flex items-center gap-1.5 transition';
    }
}

async function getReceiptPhotoUrl(receiptId) {
    if (STATE.receiptPhotoUrls[receiptId]) return STATE.receiptPhotoUrls[receiptId];
    const blob = await API.finance.getReceiptPhotoBlob(receiptId);
    const url = URL.createObjectURL(blob);
    STATE.receiptPhotoUrls[receiptId] = url;
    return url;
}

async function loadReceiptImageInto(imgEl, errorEl, receiptId) {
    if (!imgEl || !receiptId) return;
    try {
        if (errorEl) errorEl.classList.add('hidden');
        imgEl.classList.remove('hidden');
        imgEl.src = await getReceiptPhotoUrl(receiptId);
    } catch (e) {
        console.error('Receipt photo load error:', e);
        imgEl.classList.add('hidden');
        if (errorEl) errorEl.classList.remove('hidden');
    }
}

async function toggleTxModalReceiptPhoto() {
    const imgWrap = document.getElementById('tx-receipt-img-wrap');
    const imgEl = document.getElementById('tx-receipt-img');
    const errEl = document.getElementById('tx-receipt-error');
    const btn = document.getElementById('btn-toggle-tx-receipt');
    if (!imgWrap || !imgEl) return;

    const isHidden = imgWrap.classList.contains('hidden');
    if (isHidden) {
        imgWrap.classList.remove('hidden');
        btn.textContent = 'Скрыть фото';
        if (!imgEl.getAttribute('src') && imgEl.dataset.receiptId) {
            await loadReceiptImageInto(imgEl, errEl, imgEl.dataset.receiptId);
        }
    } else {
        imgWrap.classList.add('hidden');
        btn.textContent = 'Показать фото';
    }
}

async function openReceiptPhotoZoom(receiptId) {
    const modal = document.getElementById('modal-receipt-photo');
    const img = document.getElementById('receipt-photo-full');
    if (!modal || !img || !receiptId) return;
    try {
        img.src = await getReceiptPhotoUrl(receiptId);
        modal.classList.remove('hidden');
        modal.classList.add('flex');
    } catch (e) {
        console.error(e);
        alert('Не удалось загрузить фото чека');
    }
}

function closeReceiptPhotoZoom() {
    const modal = document.getElementById('modal-receipt-photo');
    if (!modal) return;
    modal.classList.add('hidden');
    modal.classList.remove('flex');
}

async function openFutureTransactionsModal() {
    const modal = document.getElementById('modal-future-tx');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    await loadFutureTransactions();
}

function renderFutureTxRow(t) {
    const cats = getCategoriesForType(t.type);
    const hasCat = cats.includes(t.category);
    const catOptions = [
        ...(hasCat || !t.category ? [] : [t.category]),
        ...cats
    ].map(c => `<option value="${escapeHtml(c)}" ${c === t.category ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('');

    const dateVal = String(t.date || '').slice(0, 10);
    return `
        <div class="p-3 bg-gray-50 rounded-xl border border-gray-200 space-y-2" data-future-tx-row="${t.id}" data-type="${escapeHtml(t.type)}" data-tag="${escapeHtml(t.tag || '')}">
            <div class="grid grid-cols-1 md:grid-cols-12 gap-2 items-center">
                <input type="date" class="js-ftx-date md:col-span-3 border border-gray-200 rounded-lg px-2.5 py-1.5 text-xs font-bold bg-white" value="${escapeHtml(dateVal)}">
                <select class="js-ftx-category md:col-span-3 border border-gray-200 rounded-lg px-2.5 py-1.5 text-xs font-bold bg-white">${catOptions}</select>
                <input type="number" step="0.01" class="js-ftx-amount md:col-span-2 border border-gray-200 rounded-lg px-2.5 py-1.5 text-xs font-bold bg-white" value="${t.amount}">
                <input type="text" class="js-ftx-comment md:col-span-4 border border-gray-200 rounded-lg px-2.5 py-1.5 text-xs bg-white" value="${escapeHtml(t.comment || '')}" placeholder="Комментарий">
            </div>
            <div class="flex justify-between items-center gap-2">
                <span class="text-[11px] font-bold ${t.type === 'income' ? 'text-green-600' : 'text-red-500'}">
                    #${t.id} • ${t.type === 'income' ? 'Доход' : (t.type === 'transfer' ? 'Перевод' : 'Расход')} • Тег: ${escapeHtml(t.tag || '-')}
                </span>
                <div class="flex gap-2">
                    <button type="button" class="js-future-save-tx px-3 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold" data-id="${t.id}">Сохранить</button>
                    <button type="button" class="js-future-del-tx px-2.5 py-1 bg-red-50 hover:bg-red-100 text-red-600 rounded-lg text-xs font-bold" data-id="${t.id}">Удалить</button>
                </div>
            </div>
        </div>
    `;
}

async function loadFutureTransactions() {
    const container = document.getElementById('future-tx-list');
    if (!container) return;
    container.innerHTML = '<div class="text-center py-8 text-gray-400 text-sm">Загрузка...</div>';

    try {
        const today = formatDateISO(new Date());
        const items = await API.finance.getFutureTransactions(today);

        if (!items.length) {
            container.innerHTML = '<div class="text-center py-10 text-gray-400 font-medium">🎉 Траты из будущего отсутствуют</div>';
            return;
        }

        const groups = new Map();
        items.forEach(t => {
            const key = t.receipt_id ? `receipt_${t.receipt_id}` : 'standalone';
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key).push(t);
        });

        const htmlParts = [];
        for (const [key, list] of groups.entries()) {
            if (key.startsWith('receipt_')) {
                const first = list[0];
                const receiptId = first.receipt_id;
                const receiptDateVal = String(first.receipt_date || first.date || today).slice(0, 10);
                htmlParts.push(`
                    <div class="border border-amber-200 bg-amber-50/40 rounded-2xl p-4 space-y-4" data-receipt-group="${receiptId}">
                        <div class="flex flex-wrap justify-between items-center gap-3 pb-3 border-b border-amber-100">
                            <div>
                                <div class="font-bold text-gray-900">🧾 Чек #${receiptId} ${first.receipt_shop ? `— ${escapeHtml(first.receipt_shop)}` : ''}</div>
                                <div class="text-xs text-gray-500">Дата в чеке: <b>${escapeHtml(receiptDateVal)}</b>${first.receipt_total ? ` • Итого: <b>${formatCurrency(first.receipt_total)}</b>` : ''} • Позиций из будущего: ${list.length}</div>
                            </div>
                            <div class="flex flex-wrap items-center gap-2">
                                <input type="date" class="js-receipt-bulk-date border border-amber-200 bg-white rounded-xl px-3 py-1.5 text-xs font-bold" value="${escapeHtml(today)}">
                                <button type="button" class="js-future-fix-receipt-date px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold" data-receipt-id="${receiptId}">Применить дату ко всему чеку</button>
                            </div>
                        </div>
                        <div class="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                            <div class="lg:col-span-4 bg-white border border-gray-200 rounded-2xl p-2 flex flex-col items-center justify-center min-h-[200px]">
                                ${first.has_receipt_photo ? `
                                    <img class="js-future-receipt-img js-receipt-zoom w-full max-h-96 object-contain rounded-xl cursor-zoom-in" data-receipt-id="${receiptId}" alt="Фото чека #${receiptId}">
                                    <div class="js-future-receipt-err hidden text-xs text-red-500 py-4 text-center">Не удалось загрузить фото чека</div>
                                    <span class="text-[11px] text-gray-400 mt-1">Нажмите на фото, чтобы увеличить</span>
                                ` : '<div class="text-xs text-gray-400 py-8 text-center">Фото чека не сохранено</div>'}
                            </div>
                            <div class="lg:col-span-8 space-y-2">
                                ${list.map(renderFutureTxRow).join('')}
                            </div>
                        </div>
                    </div>
                `);
            } else {
                htmlParts.push(`
                    <div class="border border-gray-200 bg-white rounded-2xl p-4 space-y-3">
                        <div class="font-bold text-gray-800">📌 Отдельные операции без чека (${list.length})</div>
                        <div class="space-y-2">
                            ${list.map(renderFutureTxRow).join('')}
                        </div>
                    </div>
                `);
            }
        }

        container.innerHTML = htmlParts.join('');

        // Асинхронно подгружаем фото чеков через авторизованный fetch
        container.querySelectorAll('.js-future-receipt-img').forEach(img => {
            const group = img.closest('[data-receipt-group]');
            const errEl = group?.querySelector('.js-future-receipt-err');
            loadReceiptImageInto(img, errEl, img.dataset.receiptId);
        });
    } catch (e) {
        console.error('Load future tx error:', e);
        container.innerHTML = '<div class="text-center py-8 text-red-500 text-sm">Ошибка загрузки данных</div>';
    }
}

async function handleFutureTxClick(e) {
    const zoomImg = e.target.closest('.js-receipt-zoom');
    if (zoomImg && zoomImg.dataset.receiptId) {
        openReceiptPhotoZoom(zoomImg.dataset.receiptId);
        return;
    }

    const fixBtn = e.target.closest('.js-future-fix-receipt-date');
    if (fixBtn) {
        const receiptId = fixBtn.dataset.receiptId;
        const group = fixBtn.closest('[data-receipt-group]');
        const newDate = group?.querySelector('.js-receipt-bulk-date')?.value;
        if (!newDate) return alert('Укажите дату');
        try {
            await API.finance.updateReceiptDate(receiptId, newDate);
            await Promise.all([loadFutureTransactions(), refreshFinanceData()]);
        } catch (err) {
            console.error(err);
            alert('Ошибка обновления даты чека');
        }
        return;
    }

    const saveBtn = e.target.closest('.js-future-save-tx');
    if (saveBtn) {
        const id = saveBtn.dataset.id;
        const row = saveBtn.closest('[data-future-tx-row]');
        if (!row) return;
        const payload = {
            id,
            type: row.dataset.type,
            tag: row.dataset.tag,
            date: row.querySelector('.js-ftx-date').value,
            category: row.querySelector('.js-ftx-category').value,
            amount: row.querySelector('.js-ftx-amount').value,
            comment: row.querySelector('.js-ftx-comment').value
        };
        try {
            await API.finance.editTransaction(payload);
            await Promise.all([loadFutureTransactions(), refreshFinanceData()]);
        } catch (err) {
            console.error(err);
            alert('Ошибка сохранения записи');
        }
        return;
    }

    const delBtn = e.target.closest('.js-future-del-tx');
    if (delBtn) {
        if (!confirm('Удалить эту запись?')) return;
        try {
            await API.finance.deleteTransaction(delBtn.dataset.id);
            await Promise.all([loadFutureTransactions(), refreshFinanceData()]);
        } catch (err) {
            console.error(err);
            alert('Ошибка удаления записи');
        }
    }
}

async function handleTxSubmit(e) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.target).entries());
    await API.finance[data.id ? 'editTransaction' : 'addTransaction'](data);
    closeAllModals();
    await refreshFinanceData();
}

function renderDoughnut(id, dataMap, key) {
    const ctx = document.getElementById(id);
    if (!ctx) return;
    if (STATE.charts[key]) STATE.charts[key].destroy();
    
    // Фильтрация категорий расходов: объединяем категории с суммой < 2000 в "Другое"
    let sorted = Object.entries(dataMap).sort((a,b) => b[1]-a[1]);
    
    // Если это диаграмма расходов (id === 'chartCategories'), применяем фильтрацию
    if (id === 'chartCategories') {
        let otherSum = 0;
        sorted = sorted.filter(([category, amount]) => {
            if (amount < 2000) {
                otherSum += amount;
                return false;
            }
            return true;
        });
        
        // Добавляем "Другое" если есть что добавлять
        if (otherSum > 0) {
            sorted.push(['Другое', otherSum]);
        }
    }
    
    STATE.charts[key] = new Chart(ctx, {
        type: 'doughnut',
        data: {
            labels: sorted.map(i => i[0]),
            datasets: [{ 
                data: sorted.map(i => i[1]), 
                backgroundColor: ['#3b82f6','#ef4444','#10b981','#f59e0b','#8b5cf6', '#94a3b8'],
                borderWidth: 0
            }]
        },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'right', labels: { boxWidth: 10 } } } }
    });
}

function renderBarChart(id, labels, data1, data2) {
    const ctx = document.getElementById(id);
    if(!ctx) return;
    if(STATE.charts.month) STATE.charts.month.destroy();
    STATE.charts.month = new Chart(ctx, {
        type: 'bar',
        data: {
            labels,
            datasets: [
                { label: 'Доход', data: data1, backgroundColor: '#10b981', borderRadius: 4 },
                { label: 'Расход', data: data2, backgroundColor: '#ef4444', borderRadius: 4 }
            ]
        },
        options: { responsive: true, maintainAspectRatio: false, scales: { x: { grid: { display: false } } } }
    });
}

function renderDepositStats(data) {
    const depositNames = STATE.accounts.filter(a => a.is_deposit).map(a => a.name);
    let saved = 0, withdrawn = 0;

    data.forEach(t => {
        if (t.type === 'transfer' && depositNames.includes(t.target_account)) saved += t.amount;
        // Добавляем прямые пополнения (не трансферы), но исключаем проценты
        if (t.type === 'income' && depositNames.includes(t.target_account) && t.category !== 'Проценты') saved += t.amount;
        
        if (t.type === 'transfer' && depositNames.includes(t.source_account)) withdrawn += t.amount;
    });

    document.getElementById('stat-savings-in').textContent = `+${formatCurrency(saved)}`;
    document.getElementById('stat-savings-out').textContent = `-${formatCurrency(withdrawn)}`;
    
    const net = saved - withdrawn;
    const netEl = document.getElementById('stat-savings-net');
    netEl.textContent = (net > 0 ? '+' : '') + formatCurrency(net);
    netEl.className = `font-bold ${net > 0 ? 'text-green-600' : 'text-gray-800'}`;
    
    const max = Math.max(saved, withdrawn, 1);
    document.getElementById('bar-savings-in').style.width = `${max > 0 ? (saved/max)*100 : 0}%`;
    document.getElementById('bar-savings-out').style.width = `${max > 0 ? (withdrawn/max)*100 : 0}%`;
}

async function loadDebts() {
    const debts = await API.students.getDebts();
    const list = document.getElementById('debts-list');
    const panel = document.getElementById('debts-panel');
    if(!debts.length) { panel.classList.add('hidden'); return; }
    panel.classList.remove('hidden');
    list.innerHTML = debts.map(d => `
        <div class="bg-white p-2.5 rounded-xl border border-red-100 flex justify-between items-center gap-2">
            <div class="min-w-0">
                <div class="text-sm font-bold text-gray-800 truncate">${escapeHtml(d.student_name)}</div>
                <div class="text-[11px] text-gray-400">${escapeHtml(d.subject || 'Урок')} • ${d.date ? new Date(d.date).toLocaleDateString() : ''}</div>
            </div>
            <div class="flex items-center gap-2 shrink-0">
                <span class="text-sm font-bold text-red-600">${formatCurrency(d.amount)}</span>
                <button type="button" onclick="payDebtFromWeb(${d.id})" class="px-2.5 py-1 bg-green-50 hover:bg-green-100 text-green-700 rounded-lg text-xs font-bold transition">💰 Оплачено</button>
            </div>
        </div>
    `).join('');
}

window.payDebtFromWeb = async (id) => {
    if (!confirm('Отметить долг как оплаченный и начислить доход?')) return;
    try {
        await API.students.payDebt(id);
        await Promise.all([loadDebts(), refreshFinanceData()]);
    } catch (e) {
        console.error('Pay debt error:', e);
        alert('Ошибка оплаты долга');
    }
};

// --- ПЕРЕВОДЫ, ДЕПОЗИТЫ И СВЕРКА БАЛАНСА ---
function getAccountNames() {
    const names = new Set(['Основной']);
    Object.keys(STATE.balances || {}).forEach(k => names.add(k));
    (STATE.accounts || []).forEach(a => { if (a.name) names.add(a.name); });
    return Array.from(names);
}

function openTransferModal() {
    const modal = document.getElementById('modal-transfer');
    const form = document.getElementById('form-transfer');
    const accounts = getAccountNames();
    const opts = accounts.map(a => `<option value="${escapeHtml(a)}">${escapeHtml(a)}</option>`).join('');
    form.reset();
    form.sourceAccount.innerHTML = opts;
    form.targetAccount.innerHTML = opts;
    if (accounts.length > 1) form.targetAccount.value = accounts[1];
    form.date.value = formatDateISO(new Date());
    modal.classList.remove('hidden');
    modal.classList.add('flex');
}

async function handleTransferSubmit(e) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.target).entries());
    try {
        await API.finance.transfer(data);
        closeAllModals();
        await refreshFinanceData();
    } catch (err) {
        alert(err.message || 'Ошибка перевода');
    }
}

function openDepositModal() {
    const modal = document.getElementById('modal-deposit');
    const form = document.getElementById('form-deposit');
    form.reset();
    form.fromMain.checked = true;
    modal.classList.remove('hidden');
    modal.classList.add('flex');
}

async function handleDepositSubmit(e) {
    e.preventDefault();
    const form = e.target;
    const data = Object.fromEntries(new FormData(form).entries());
    data.fromMain = form.fromMain.checked;
    try {
        await API.finance.createDeposit(data);
        closeAllModals();
        await refreshFinanceData();
    } catch (err) {
        alert(err.message || 'Ошибка создания депозита');
    }
}

function openReconcileModal() {
    const modal = document.getElementById('modal-reconcile');
    const form = document.getElementById('form-reconcile');
    const accounts = getAccountNames();
    form.reset();
    form.account.innerHTML = accounts.map(a => `<option value="${escapeHtml(a)}">${escapeHtml(a)}</option>`).join('');
    updateReconcilePreview();
    modal.classList.remove('hidden');
    modal.classList.add('flex');
}

function updateReconcilePreview() {
    const acc = document.getElementById('reconcile-account')?.value;
    const current = (STATE.balances && acc) ? (STATE.balances[acc] || 0) : 0;
    const el = document.getElementById('reconcile-current');
    if (el) el.textContent = formatCurrency(current);
    const input = document.querySelector('#form-reconcile input[name="actualBalance"]');
    if (input) input.value = current;
}

async function handleReconcileSubmit(e) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.target).entries());
    try {
        await API.finance.reconcileBalance(data);
        closeAllModals();
        await refreshFinanceData();
    } catch (err) {
        alert(err.message || 'Ошибка сверки баланса');
    }
}

// --- КАТЕГОРИИ И КЛЮЧЕВЫЕ СЛОВА ---
async function openCategoriesModal() {
    const modal = document.getElementById('modal-categories');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    await loadCategoriesManager();
}

async function loadCategoriesManager() {
    const [catsData, keywords] = await Promise.all([
        API.finance.getCategories(),
        API.finance.getKeywords().catch(() => [])
    ]);
    const renderCatList = (items, type) => (items || []).map(c => `
        <div class="flex items-center justify-between gap-2 px-3 py-2 bg-gray-50 rounded-xl border border-gray-100">
            <span class="text-sm font-medium text-gray-800 truncate">${escapeHtml(c)}</span>
            <div class="flex gap-1.5 shrink-0">
                <button type="button" class="js-cat-rename px-2 py-1 bg-white hover:bg-blue-50 text-blue-600 rounded-lg text-xs font-bold border border-gray-200" data-name="${escapeHtml(c)}" data-type="${type}">✎</button>
                <button type="button" class="js-cat-del px-2 py-1 bg-white hover:bg-red-50 text-red-500 rounded-lg text-xs font-bold border border-gray-200" data-name="${escapeHtml(c)}" data-type="${type}">×</button>
            </div>
        </div>
    `).join('') || '<div class="text-xs text-gray-400">Пусто</div>';

    document.getElementById('cat-mgr-expense').innerHTML = renderCatList(catsData.expense || [], 'expense');
    document.getElementById('cat-mgr-income').innerHTML = renderCatList(catsData.income || [], 'income');

    document.getElementById('keywords-mgr-list').innerHTML = keywords.length ? keywords.map(k => `
        <span class="inline-flex items-center gap-1.5 px-2.5 py-1 bg-gray-100 rounded-xl text-xs">
            <span class="font-bold text-gray-800">${escapeHtml(k.keyword)}</span>
            <span class="text-gray-400">→</span>
            <span class="text-blue-600 font-bold">${escapeHtml(k.category)}</span>
            <button type="button" class="js-kw-del text-red-400 hover:text-red-600 font-bold ml-1" data-keyword="${escapeHtml(k.keyword)}">×</button>
        </span>
    `).join('') : '<div class="text-xs text-gray-400">Ключевых слов пока нет</div>';
}

async function handleAddCategorySubmit(e) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.target).entries());
    try {
        await API.finance.addCategory(data);
        e.target.reset();
        await Promise.all([loadCategoriesManager(), refreshFinanceData()]);
    } catch (err) {
        alert(err.message || 'Ошибка добавления категории');
    }
}

async function handleCategoriesModalClick(e) {
    const renameBtn = e.target.closest('.js-cat-rename');
    if (renameBtn) {
        const oldName = renameBtn.dataset.name;
        const type = renameBtn.dataset.type;
        const newName = prompt(`Новое название для «${oldName}»:`, oldName);
        if (!newName || newName.trim() === oldName) return;
        await API.finance.renameCategory({ oldName, newName: newName.trim(), type });
        await Promise.all([loadCategoriesManager(), refreshFinanceData()]);
        return;
    }

    const delBtn = e.target.closest('.js-cat-del');
    if (delBtn) {
        const name = delBtn.dataset.name;
        const type = delBtn.dataset.type;
        if (!confirm(`Удалить категорию «${name}»?`)) return;
        await API.finance.deleteCategory({ name, type });
        await Promise.all([loadCategoriesManager(), refreshFinanceData()]);
        return;
    }

    const kwBtn = e.target.closest('.js-kw-del');
    if (kwBtn) {
        await API.finance.deleteKeyword(kwBtn.dataset.keyword);
        await loadCategoriesManager();
    }
}

// --- УПРАВЛЕНИЕ ЧЕКАМИ ---
async function openReceiptsModal() {
    const modal = document.getElementById('modal-receipts');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    await loadReceiptsManager();
}

async function loadReceiptsManager() {
    const container = document.getElementById('receipts-mgr-list');
    container.innerHTML = '<div class="text-center py-8 text-gray-400 text-sm">Загрузка...</div>';
    try {
        const receipts = await API.finance.getReceipts();
        if (!receipts.length) {
            container.innerHTML = '<div class="text-center py-10 text-gray-400">Чеков пока нет</div>';
            return;
        }
        container.innerHTML = receipts.map(r => `
            <div class="border border-gray-200 rounded-2xl p-4 bg-gray-50/60 space-y-3" data-receipt-card="${r.id}">
                <div class="flex flex-wrap justify-between items-start gap-3">
                    <div>
                        <div class="font-bold text-gray-900">🧾 Чек #${r.id} — ${escapeHtml(r.display_shop || 'Магазин')}</div>
                        <div class="text-xs text-gray-500">
                            Оригинал: ${escapeHtml(r.shop_name || '—')} • Позиций: ${r.items.length} • Итого: <b>${formatCurrency(r.total_sum || 0)}</b>
                        </div>
                    </div>
                    <div class="flex flex-wrap items-center gap-2">
                        ${r.has_receipt_photo ? `<button type="button" class="js-rm-photo px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-xl text-xs font-bold" data-receipt-id="${r.id}">📷 Фото</button>` : ''}
                        <button type="button" class="js-rm-del px-3 py-1.5 bg-red-50 hover:bg-red-100 text-red-600 rounded-xl text-xs font-bold" data-receipt-id="${r.id}">🗑 Удалить чек</button>
                    </div>
                </div>
                <div class="flex flex-wrap gap-2 items-center">
                    <input type="text" class="js-rm-alias border border-gray-200 bg-white rounded-xl px-3 py-1.5 text-xs flex-1 min-w-[180px]" value="${escapeHtml(r.brand_name || r.shop_name || '')}" placeholder="Алиас магазина (например, Magnum)">
                    <button type="button" class="js-rm-save-alias px-3 py-1.5 bg-gray-800 hover:bg-gray-900 text-white rounded-xl text-xs font-bold" data-raw="${escapeHtml(r.shop_name || '')}">Сохранить название</button>
                    <input type="date" class="js-rm-date border border-gray-200 bg-white rounded-xl px-3 py-1.5 text-xs font-bold" value="${escapeHtml(String(r.date || '').slice(0, 10))}">
                    <button type="button" class="js-rm-save-date px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold" data-receipt-id="${r.id}">Сменить дату</button>
                </div>
                <div class="bg-white rounded-xl border border-gray-100 p-2.5 space-y-1 max-h-40 overflow-y-auto">
                    ${r.items.length ? r.items.map(it => `
                        <div class="flex justify-between text-xs gap-2">
                            <span class="truncate text-gray-700"><b>${escapeHtml(it.category)}</b> — ${escapeHtml(it.comment || '')}</span>
                            <span class="font-bold text-gray-900 shrink-0">${formatCurrency(it.amount)}</span>
                        </div>
                    `).join('') : '<div class="text-xs text-gray-400">Связанные позиции не найдены</div>'}
                </div>
            </div>
        `).join('');
    } catch (e) {
        console.error(e);
        container.innerHTML = '<div class="text-center py-8 text-red-500 text-sm">Ошибка загрузки чеков</div>';
    }
}

async function handleReceiptsManagerClick(e) {
    const photoBtn = e.target.closest('.js-rm-photo');
    if (photoBtn) {
        openReceiptPhotoZoom(photoBtn.dataset.receiptId);
        return;
    }

    const aliasBtn = e.target.closest('.js-rm-save-alias');
    if (aliasBtn) {
        const card = aliasBtn.closest('[data-receipt-card]');
        const raw = aliasBtn.dataset.raw;
        const brand = card?.querySelector('.js-rm-alias')?.value?.trim();
        if (!raw || !brand) return alert('Введите название магазина');
        await API.finance.saveShopAlias(raw, brand);
        await Promise.all([loadReceiptsManager(), loadShopAnalytics()]);
        return;
    }

    const dateBtn = e.target.closest('.js-rm-save-date');
    if (dateBtn) {
        const card = dateBtn.closest('[data-receipt-card]');
        const newDate = card?.querySelector('.js-rm-date')?.value;
        if (!newDate) return alert('Укажите дату');
        await API.finance.updateReceiptDate(dateBtn.dataset.receiptId, newDate);
        await Promise.all([loadReceiptsManager(), refreshFinanceData()]);
        return;
    }

    const delBtn = e.target.closest('.js-rm-del');
    if (delBtn) {
        if (!confirm('Удалить этот чек и все его позиции из транзакций?')) return;
        await API.finance.deleteReceipt(delBtn.dataset.receiptId);
        await Promise.all([loadReceiptsManager(), refreshFinanceData()]);
    }
}

async function initCalendar() {
    const frame = document.getElementById('calendar-frame');
    if (!frame || frame.dataset.loaded) return;
    const res = await API.system.getConfig();
    if(res.calendarId) {
        frame.src = `https://calendar.google.com/calendar/embed?src=${encodeURIComponent(res.calendarId)}&ctz=Asia%2FAlmaty`;
        frame.dataset.loaded = '1';
    }
}

function resetFilters() {
    // Сбрасываем селекты и поиск
    document.getElementById('filter-category').value = 'ALL';
    document.getElementById('filter-type').value = 'ALL';
    document.getElementById('filter-tag').value = '';
    document.getElementById('filter-search').value = '';
    
    // Сбрасываем даты на "Текущий месяц"
    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    document.getElementById('filter-date-start').value = formatDateISO(startOfMonth);
    document.getElementById('filter-date-end').value = formatDateISO(now);

    // Применяем изменения
    applyFilters();
}

// Открытие модалки редактирования
window.openShoppingEdit = (id) => {
    // Ищем товар в локальном стейте (id может быть строкой или числом, поэтому нестрогое сравнение)
    const item = STATE.shopping.find(i => i.id == id);
    if (!item) return;

    const modal = document.getElementById('modal-shop-edit');
    const form = document.getElementById('form-shop-edit');
    
    // Заполняем форму
    form.id.value = item.id;
    form.title.value = item.title || item.item_name;
    form.type.value = item.type;
    form.price_estimate.value = item.price_estimate || '';
    form.url.value = item.url || '';

    modal.classList.remove('hidden');
    modal.classList.add('flex');
};

// Сабмит формы редактирования
async function handleShoppingEditSubmit(e) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.target).entries());
    
    // Отправляем action 'edit'
    await API.shopping.action({ action: 'edit', ...data });
    
    closeAllModals();
    loadShopping();
}

// --- АНАЛИТИКА МАГАЗИНОВ ---
async function loadShopAnalytics() {
    const tbody = document.getElementById('shop-analytics-body');
    if (!tbody) return;

    try {
        const res = await fetch('/budzet/analytics/shops', {
             headers: { 'Authorization': `Bearer ${getCookie('token')}` } 
        }); 
        
        const data = await (await fetchWithAuth('/budzet/analytics/shops')).json();

        if (data.length === 0) {
            tbody.innerHTML = '<tr><td colspan="4" class="p-4 text-center text-gray-400">Нет данных о чеках</td></tr>';
            return;
        }

        tbody.innerHTML = data.map((shop, index) => {
            const icon = index === 0 ? '🥇' : (index === 1 ? '🥈' : (index === 2 ? '🥉' : ''));
            return `
                <tr class="hover:bg-gray-50 transition">
                    <td class="p-3 font-bold text-gray-800">
                        ${icon} ${shop.shop_name}
                    </td>
                    <td class="p-3 text-center">
                        <span class="bg-blue-50 text-blue-600 px-2 py-1 rounded-lg text-xs font-bold">${shop.visit_count}</span>
                    </td>
                    <td class="p-3 text-right font-medium">
                        ${formatCurrency(shop.avg_check)}
                    </td>
                    <td class="p-3 text-right font-bold text-gray-900">
                        ${formatCurrency(shop.total_spent)}
                    </td>
                </tr>
            `;
        }).join('');
        
    } catch (e) {
        console.error('Ошибка загрузки магазинов:', e);
    }
}

// Хелпер для куки (если вдруг fetchWithAuth не сработает, пригодится)
function getCookie(name) {
    const value = `; ${document.cookie}`;
    const parts = value.split(`; ${name}=`);
    if (parts.length === 2) return parts.pop().split(';').shift();
}

// --- WORDS (Английские слова) ---
let currentWordIndex = 0;
let isFlipped = false;

async function loadWords() {
    try {
        document.getElementById('words-loading').classList.remove('hidden');
        document.getElementById('words-content').classList.add('hidden');

        STATE.words = await API.words.getAll();

        document.getElementById('words-count').textContent = STATE.words.length;
        document.getElementById('words-list').innerHTML = STATE.words.map(w => `
            <div class="bg-white p-4 rounded-xl border border-gray-100 hover:shadow-md transition relative group" data-id="${w.id}">
                <div class="font-bold text-lg text-blue-600">${w.word}</div>
                <div class="text-gray-700 mt-1">${w.translation}</div>
                ${w.definition ? `<div class="text-sm text-gray-500 italic mt-2">${w.definition}</div>` : ''}
                ${w.example ? `<div class="text-xs text-gray-400 mt-1">"${w.example}"</div>` : ''}
                <div class="text-xs text-gray-300 mt-2">${w.date}</div>
                <button class="absolute top-2 right-2 text-red-400 hover:text-red-600 font-bold opacity-0 group-hover:opacity-100 transition" onclick="deleteWord(${w.id})">×</button>
            </div>
        `).join('') || '<div class="col-span-full text-center text-gray-400 py-8">Нет слов для повторения</div>';

        document.getElementById('words-loading').classList.add('hidden');
        document.getElementById('words-content').classList.remove('hidden');
    } catch (e) {
        console.error('Load words error:', e);
        document.getElementById('words-loading').innerHTML = '<p class="text-red-500">Ошибка загрузки слов</p>';
    }
}

function startFlashcards() {
    if (STATE.words.length === 0) {
        alert('Нет слов для повторения');
        return;
    }
    // Перемешиваем слова для случайного порядка
    STATE.words = [...STATE.words].sort(() => Math.random() - 0.5);
    currentWordIndex = 0;
    isFlipped = false;
    document.getElementById('words-content').classList.add('hidden');
    document.getElementById('flashcard-mode').classList.remove('hidden');
    showCurrentWord();
}

function showCurrentWord() {
    const word = STATE.words[currentWordIndex];
    document.getElementById('flashcard-front').textContent = word.word;
    document.getElementById('flashcard-translation').textContent = word.translation;
    document.getElementById('flashcard-definition').textContent = word.definition || '';
    document.getElementById('flashcard-example').textContent = word.example || '';
    flipCard(false); // Сброс на переднюю сторону
}

function flipCard(force = null) {
    const card = document.getElementById('flashcard-card');
    const front = document.getElementById('flashcard-front');
    const back = document.getElementById('flashcard-back');

    if (force !== null) {
        isFlipped = force;
    } else {
        isFlipped = !isFlipped;
    }

    if (isFlipped) {
        front.classList.add('hidden');
        back.classList.remove('hidden');
    } else {
        back.classList.add('hidden');
        front.classList.remove('hidden');
    }
}

function prevWord() {
    if (currentWordIndex > 0) {
        currentWordIndex--;
        showCurrentWord();
    }
}

function nextWord() {
    if (currentWordIndex < STATE.words.length - 1) {
        currentWordIndex++;
        showCurrentWord();
    } else {
        alert('Все слова пройдены!');
    }
}

function exitFlashcards() {
    document.getElementById('flashcard-mode').classList.add('hidden');
    document.getElementById('words-content').classList.remove('hidden');
}

async function deleteWord(id) {
    if (!confirm('Удалить это слово?')) return;
    try {
        await API.words.delete(id);
        loadWords(); // Перезагружаем список слов
    } catch (e) {
        console.error('Delete word error:', e);
        alert('Ошибка удаления слова');
    }
}

window.deleteWord = deleteWord; // Экспортируем в глобальную область

// --- FILES (ФАЙЛЫ) ---
async function loadFiles() {
    try {
        const files = await API.files.getAll();
        const container = document.getElementById('files-list');
        if (files.length === 0) {
            container.innerHTML = '<div class="text-center text-gray-400 py-8">Нет загруженных файлов</div>';
            return;
        }

        container.innerHTML = files.map(f => `
            <div class="bg-white p-4 rounded-xl border border-gray-100 hover:shadow-md transition relative group" data-id="${f.id}">
                <div class="flex items-start justify-between">
                    <div class="flex-1 min-w-0">
                        <div class="font-bold text-gray-800 truncate">${f.original_name}</div>
                        <div class="text-xs text-gray-500 mt-1">${new Date(f.upload_date).toLocaleString()}</div>
                    </div>
                    <div class="flex gap-2 ml-4">
                        <a href="/budzet/files/${f.id}" target="_blank" class="text-blue-600 hover:text-blue-800 font-bold px-3 py-1 bg-blue-50 rounded-lg text-sm">📥 Скачать</a>
                        <button class="js-del-file text-red-400 hover:text-red-600 font-bold px-2 opacity-0 group-hover:opacity-100 transition">×</button>
                    </div>
                </div>
            </div>
        `).join('');
    } catch (e) {
        console.error('Load files error:', e);
        document.getElementById('files-list').innerHTML = '<div class="text-center text-red-500 py-8">Ошибка загрузки файлов</div>';
    }
}

async function handleFileUpload(e) {
    e.preventDefault();
    const formData = new FormData(e.target);
    try {
        await API.files.upload(formData);
        e.target.reset();
        loadFiles();
        alert('Файл успешно загружен!');
    } catch (e) {
        console.error('Upload error:', e);
        alert('Ошибка загрузки файла: ' + e.message);
    }
}

async function handleFileClick(e) {
    if (e.target.classList.contains('js-del-file')) {
        const fileDiv = e.target.closest('[data-id]');
        if (!fileDiv) return;
        const fileId = fileDiv.dataset.id;
        if (confirm('Удалить этот файл?')) {
            try {
                await API.files.delete(fileId);
                loadFiles();
            } catch (e) {
                console.error('Delete file error:', e);
                alert('Ошибка удаления файла');
            }
        }
    }
}

// --- РЕНДЕР СТАТИСТИКИ ИСПОЛЬЗОВАНИЯ ---
function renderUsageStats(avgStats, allStats, selectedUser, selectedType) {
    if (selectedUser) {
        // Фильтруем по пользователю
        const userStats = allStats.filter(s => s.first_name === selectedUser)
            .reduce((acc, s) => {
                acc[s.function_name] = (acc[s.function_name] || 0) + s.count;
                return acc;
            }, {});
        return Object.entries(userStats).map(([func, count]) => `
            <div class="bg-gray-50 p-4 rounded-xl border border-gray-200">
                <div class="text-sm font-bold text-gray-700">${func}</div>
                <div class="text-2xl font-extrabold text-blue-600 mt-2">${count}</div>
            </div>
        `).join('');
    } else {
        // Средние по всем
        return avgStats.map(stat => `
            <div class="bg-gray-50 p-4 rounded-xl border border-gray-200">
                <div class="text-sm font-bold text-gray-700">${stat.function_name}</div>
                <div class="text-2xl font-extrabold text-blue-600 mt-2">${stat.avg_count.toFixed(1)}</div>
                <div class="text-xs text-gray-500 mt-1">${stat.user_count} пользователей</div>
            </div>
        `).join('');
    }
}

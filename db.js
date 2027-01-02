const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const DB_PATH = path.resolve(__dirname, 'finance.db');
const config = require('./config');
const db = new sqlite3.Database(DB_PATH, (err) => {
    if (err) {
        console.error('Ошибка подключения к БД:', err.message);
    } else {
        console.log('Подключение к SQLite успешно.');
        db.configure('busyTimeout', 5000);
        db.run('PRAGMA journal_mode = WAL;', (walErr) => {
            if (walErr) console.warn('SQLite WAL pragma warning:', walErr.message);
        });
        db.run('PRAGMA synchronous = NORMAL;');
        initializeTables();
    }
});

function initializeTables() {
    db.serialize(() => {
        // --- 1. Таблица Пользователей (Whitelisting) ---
        db.run(`CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT, 
            telegram_id INTEGER UNIQUE, 
            username TEXT, 
            first_name TEXT, 
            password TEXT,
            role TEXT DEFAULT 'user', -- 'admin' или 'user'
            is_approved INTEGER DEFAULT 0, -- 0 = ждет, 1 = принят
            created_at TEXT
        )`);
        
        // Миграция для старых баз: пытаемся добавить колонку, если её нет
        db.run("ALTER TABLE users ADD COLUMN password TEXT", () => {});
        

        // --- 2. Основные таблицы (Обновляем структуру) ---
        
        db.run(`CREATE TABLE IF NOT EXISTS transactions (
            id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, type TEXT, amount REAL, category TEXT, tag TEXT, comment TEXT, date TEXT, source_account TEXT, target_account TEXT, lesson_type TEXT, receipt_id INTEGER
        )`);

        db.run(`CREATE TABLE IF NOT EXISTS accounts (
            id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, name TEXT, balance REAL DEFAULT 0, is_deposit INTEGER DEFAULT 0, rate REAL DEFAULT 0, term_date TEXT, bank_name TEXT, start_date TEXT, UNIQUE(user_id, name)
        )`);

        // Добавляем user_id
        db.run(`CREATE TABLE IF NOT EXISTS processed_events (
            event_id TEXT PRIMARY KEY, user_id INTEGER, summary TEXT, date TEXT, status TEXT
        )`);

        db.run(`CREATE TABLE IF NOT EXISTS debts (
            id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, student_name TEXT, subject TEXT, amount REAL, date TEXT, event_id TEXT, is_paid INTEGER DEFAULT 0
        )`);

        // Тут user_id не обязательна, так как item привязан к чеку/транзакции, у которой есть user_id
        db.run(`CREATE TABLE IF NOT EXISTS receipt_items (
            id INTEGER PRIMARY KEY AUTOINCREMENT, transaction_id INTEGER, item_name TEXT, quantity REAL, price REAL, shop_name TEXT, date TEXT
        )`);

        // Ранее забытая таблица чеков
        db.run(`CREATE TABLE IF NOT EXISTS receipts (
            id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, shop_name TEXT, shop_address TEXT, date TEXT, total_sum REAL, calculated_sum REAL, item_count INTEGER, discount REAL, raw_json TEXT, photo_file_id TEXT, created_at TEXT
        )`);

        db.run(`CREATE TABLE IF NOT EXISTS shop_aliases (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER,
            raw_name TEXT,    -- ТОО "Ритейл Норд"
            brand_name TEXT,  -- Magnum
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            UNIQUE(user_id, raw_name)
        )`);

        // Добавляем user_id
        db.run(`CREATE TABLE IF NOT EXISTS students (
            id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, name TEXT, subject TEXT, parents TEXT, school TEXT, grade TEXT, teacher TEXT, phone TEXT, address TEXT, notes TEXT, parent_phone TEXT, lessons_per_week INTEGER DEFAULT 0, schedule_days TEXT DEFAULT '', price REAL DEFAULT 4000, is_active INTEGER DEFAULT 1, payment_mode TEXT DEFAULT 'single', subscription_lessons_total INTEGER DEFAULT 0, subscription_lessons_left INTEGER DEFAULT 0, subscription_price REAL DEFAULT 0
        )`);

        db.run(`CREATE TABLE IF NOT EXISTS student_subscriptions (
            id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, student_id INTEGER, student_name TEXT, lessons_count INTEGER, amount REAL, comment TEXT, created_at TEXT
        )`);

        // Добавляем user_id
        db.run(`CREATE TABLE IF NOT EXISTS shopping_list (
            id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, item_name TEXT, is_bought INTEGER DEFAULT 0, type TEXT DEFAULT 'buy', price_estimate REAL DEFAULT 0, created_at TEXT, completed_at TEXT, deleted_at TEXT, sort_order INTEGER DEFAULT 0
        )`);

        // Добавляем user_id
        db.run(`CREATE TABLE IF NOT EXISTS utility_readings (
            id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, date TEXT, service TEXT, reading REAL, amount REAL, comment TEXT
        )`);

        db.run(`CREATE TABLE IF NOT EXISTS utility_tariffs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER,
            name TEXT,
            effective_from TEXT,
            light_rate REAL DEFAULT 0,
            water_cold_rate REAL DEFAULT 0,
            water_hot_rate REAL DEFAULT 0,
            water_sewer_rate REAL DEFAULT 0,
            gas_rate REAL DEFAULT 0,
            fixed_json TEXT DEFAULT '{}',
            created_at TEXT
        )`);

        // Добавляем user_id
        db.run(`CREATE TABLE IF NOT EXISTS lesson_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, student_id INTEGER, student_name TEXT, date TEXT, status TEXT, reason TEXT, lost_income REAL DEFAULT 0
        )`);

        // Добавляем user_id
        db.run(`CREATE TABLE IF NOT EXISTS todos (
            id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, text TEXT, is_done INTEGER DEFAULT 0, period TEXT DEFAULT 'urgent', created_at TEXT, completed_at TEXT, deleted_at TEXT
        )`);

        // Таблицы для обучения (ML) - делаем их персональными
        db.run(`CREATE TABLE IF NOT EXISTS product_mappings (
            id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, raw_name TEXT UNIQUE, category TEXT
        )`);
        
        db.run(`CREATE TABLE IF NOT EXISTS keywords (
            id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, keyword TEXT UNIQUE, category TEXT
        )`);

        db.run(`CREATE TABLE IF NOT EXISTS categories (
            id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, name TEXT, type TEXT, created_at TEXT
        )`);

        // Миграция для заполнения type в существующих категориях
        db.run("UPDATE categories SET type = 'income' WHERE name IN ('Зарплата', 'Фриланс', 'Подарок', 'Проценты', 'Стипендия', 'Репетиторство', 'Кэшбэк') AND (type IS NULL OR type = '')", () => {});
        db.run("UPDATE categories SET type = 'expense' WHERE type IS NULL OR type = ''", () => {});

        db.run(`CREATE TABLE IF NOT EXISTS health_stats (
            id INTEGER PRIMARY KEY AUTOINCREMENT, 
            user_id INTEGER, 
            date TEXT, 
            steps INTEGER, 
            weight REAL,
            created_at TEXT
        )`);

        db.run(`CREATE TABLE IF NOT EXISTS english_words (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER,
            word TEXT,
            translation TEXT,
            definition TEXT,
            example TEXT,
            level TEXT DEFAULT 'B1-B2',
            date TEXT
        )`);

        // Таблица настроек (Ключ - Значение)
        db.run(`CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT
        )`);

        // Таблица счетчиков использования функций
        db.run(`CREATE TABLE IF NOT EXISTS usage_counters (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER,
            function_name TEXT,
            count INTEGER DEFAULT 1,
            last_used TEXT,
            UNIQUE(user_id, function_name)
        )`);
        // Миграция: добавить колонку type
        db.run("ALTER TABLE usage_counters ADD COLUMN type TEXT DEFAULT 'web'", () => {});
        db.run("UPDATE usage_counters SET type = 'web' WHERE type IS NULL OR type = ''", () => {});
        // Создать индекс для нового UNIQUE (SQLite не позволяет менять UNIQUE, так что оставим старый)

        db.run(`CREATE TABLE IF NOT EXISTS one_second_videos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER,
        file_path TEXT,
        date TEXT,
        is_automatic INTEGER DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )`);
        db.run("ALTER TABLE one_second_videos ADD COLUMN is_automatic INTEGER DEFAULT 0", () => {});

        // --- СПОРТ: ЛОГИ И СОБЫТИЯ ---
        db.run(`CREATE TABLE IF NOT EXISTS sport_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER,
            exercise_name TEXT,
            date TEXT,
            count INTEGER DEFAULT 0,
            is_done INTEGER DEFAULT 0
        )`);
        db.run("ALTER TABLE sport_logs ADD COLUMN hang_count INTEGER DEFAULT 0", () => {});
        db.run("ALTER TABLE sport_logs ADD COLUMN updated_at TEXT", () => {});

        db.run(`CREATE TABLE IF NOT EXISTS sport_events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER,
            date TEXT,
            exercise TEXT,
            delta INTEGER DEFAULT 0,
            is_hang INTEGER DEFAULT 0,
            source TEXT DEFAULT 'bot',
            created_at TEXT
        )`);

        // --- СПОРТ: ВЫХОДНЫЕ ДНИ ---
        db.run(`CREATE TABLE IF NOT EXISTS sport_rest_days (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER,
            date TEXT,
            reason TEXT,
            created_at TEXT,
            UNIQUE(user_id, date)
        )`);

        // Миграция для usage_counters: установить type = 'web' для старых записей
        db.run("UPDATE usage_counters SET type = 'web' WHERE type IS NULL", () => {});
    
        // Заполним дефолтной ценой урока, если нет
        db.get("SELECT key FROM settings WHERE key = 'lesson_price'", (err, row) => {
            if (!row) db.run("INSERT INTO settings (key, value) VALUES ('lesson_price', '4000')");
        });
        // Миграция для модулей (Permissions)
        db.run("ALTER TABLE users ADD COLUMN modules TEXT DEFAULT 'finance'", () => {});

        db.run(`ALTER TABLE shopping_list ADD COLUMN url TEXT`, () => {});


        
        // --- 3. МИГРАЦИЯ ДАННЫХ (Добавляем user_id везде, где его нет) ---

        const tablesNeedingUserId = [
            'processed_events', 'students', 'shopping_list', 
            'utility_readings', 'lesson_history', 'todos', 
            'product_mappings', 'keywords', 'categories'
        ];

        tablesNeedingUserId.forEach(table => {
            // 1. Пытаемся добавить колонку user_id
            db.run(`ALTER TABLE ${table} ADD COLUMN user_id INTEGER`, (err) => {
                if (!err) {
                    console.log(`✅ Migrated: Added user_id to ${table}`);
                    
                    // 2. Если колонка успешно добавлена, значит это старые данные.
                    // Нужно присвоить их ТЕБЕ (Админу). 
                    // Мы возьмем твой ID из таблицы transactions (так как там он точно есть).
                    const sqlFix = `UPDATE ${table} SET user_id = (SELECT user_id FROM transactions LIMIT 1) WHERE user_id IS NULL`;
                    
                    db.run(sqlFix, (updateErr) => {
                        if (!updateErr) console.log(`🔄 Data fixed: Assigned rows in ${table} to main user.`);
                    });
                }
            });
        });
        
        // Отдельная миграция для shopping_list (твоя прошлая ошибка)
        const shopCols = ["is_bought INTEGER DEFAULT 0", "type TEXT DEFAULT 'buy'", "created_at TEXT", "completed_at TEXT", "deleted_at TEXT", "sort_order INTEGER DEFAULT 0"];
        shopCols.forEach(col => {
            db.run(`ALTER TABLE shopping_list ADD COLUMN ${col}`, () => {});
        });

        // Миграция для todos
        const todoCols = ["period TEXT DEFAULT 'urgent'", "created_at TEXT", "completed_at TEXT", "deleted_at TEXT"];
        todoCols.forEach(col => {
            db.run(`ALTER TABLE todos ADD COLUMN ${col}`, () => {});
        });
        
        // Миграция для students
        db.run(`ALTER TABLE students ADD COLUMN schedule_days TEXT DEFAULT ''`, () => {});
        db.run(`ALTER TABLE students ADD COLUMN price REAL DEFAULT 4000`, () => {});
        db.run(`ALTER TABLE students ADD COLUMN is_active INTEGER DEFAULT 1`, () => {});
        db.run(`ALTER TABLE students ADD COLUMN payment_mode TEXT DEFAULT 'single'`, () => {});
        db.run(`ALTER TABLE students ADD COLUMN subscription_lessons_total INTEGER DEFAULT 0`, () => {});
        db.run(`ALTER TABLE students ADD COLUMN subscription_lessons_left INTEGER DEFAULT 0`, () => {});
        db.run(`ALTER TABLE students ADD COLUMN subscription_price REAL DEFAULT 0`, () => {});
        db.run(`ALTER TABLE lesson_history ADD COLUMN event_id TEXT`, () => {});

        // Миграция для utility_readings (комментарий, тарифы, раздельные показания воды, газ, ручная правка)
        const utilCols = [
            "service TEXT", "reading TEXT", "amount TEXT", "comment TEXT",
            "meter_value REAL", "consumption REAL", "tariff_price REAL", "total_cost REAL",
            "tariff_id INTEGER", "reading_cold REAL", "reading_hot REAL",
            "consumption_cold REAL", "consumption_hot REAL", "calculated_amount REAL",
            "amount_is_manual INTEGER DEFAULT 0"
        ];
        utilCols.forEach(col => {
            db.run(`ALTER TABLE utility_readings ADD COLUMN ${col}`, () => {});
        });
        db.run("ALTER TABLE utility_tariffs ADD COLUMN gas_rate REAL DEFAULT 0", () => {});
        db.run("CREATE INDEX IF NOT EXISTS idx_utility_user_date ON utility_readings(user_id, date)", () => {});

        migrateUtilitiesDefaults().catch(e => {
            console.error('Ошибка миграции коммуналки:', e);
        });

        // Сидим базовые категории доходов существующим пользователям, если их ещё нет
        db.all("SELECT telegram_id FROM users WHERE telegram_id IS NOT NULL", (err, users) => {
            if (err || !users) return;
            users.forEach(u => {
                ensureDefaultIncomeCategories(u.telegram_id).catch(e => {
                    console.error('Ошибка сидинга категорий доходов:', e);
                });
            });
        });

        // Индексы для ускорения выборок
        db.run("CREATE INDEX IF NOT EXISTS idx_transactions_user_date ON transactions(user_id, date)", () => {});
        db.run("CREATE INDEX IF NOT EXISTS idx_transactions_receipt ON transactions(receipt_id)", () => {});
        db.run("CREATE INDEX IF NOT EXISTS idx_categories_user_type ON categories(user_id, type)", () => {});
        db.run("CREATE INDEX IF NOT EXISTS idx_students_user_active ON students(user_id, is_active)", () => {});

        // Одноразовая миграция: раньше админ всегда имел доступ ко всем модулям,
        // поэтому переносим дефолтное 'finance' -> 'all', чтобы далее модули можно было отключать вручную
        db.get("SELECT value FROM settings WHERE key = 'admin_modules_editable_v1'", (err, row) => {
            if (err || row) return;
            db.run("UPDATE users SET modules = 'all' WHERE role = 'admin' AND (modules IS NULL OR modules = '' OR modules = 'finance')", () => {
                db.run("INSERT OR REPLACE INTO settings (key, value) VALUES ('admin_modules_editable_v1', '1')");
            });
        });

        // Одноразовая миграция категорий расходов:
        // "Интернет" -> "Коммуналка" в транзакциях/ключевых словах, замена кнопки "Интернет" на "Маркетплейсы",
        // и перенос всех расходов с комментарием "пиндодо" в "Маркетплейсы"
        migrateExpenseCategoriesToMarketplaces().catch(e => {
            console.error('Ошибка миграции категорий (Интернет -> Коммуналка, Пиндодо -> Маркетплейсы):', e);
        });
    });
}

async function migrateExpenseCategoriesToMarketplaces() {
    const done = await getSetting('migrate_cats_marketplaces_v1', null);
    if (done === '1') return;

    const now = new Date().toISOString();

    // 1. Заменяем "Интернет" на "Маркетплейсы" в категориях (или удаляем дубль, если "Маркетплейсы" уже есть)
    const internetCats = await dbAll("SELECT id, user_id FROM categories WHERE type = 'expense' AND name = 'Интернет'");
    for (const row of internetCats) {
        const hasMp = await dbGet(
            "SELECT id FROM categories WHERE user_id = ? AND type = 'expense' AND name = 'Маркетплейсы'",
            [row.user_id]
        );
        if (hasMp) {
            await dbRun("DELETE FROM categories WHERE id = ?", [row.id]);
        } else {
            await dbRun("UPDATE categories SET name = 'Маркетплейсы' WHERE id = ?", [row.id]);
        }
    }

    // Если у кого-то из пользователей категории расходов есть, но "Интернет" не было — добавим "Маркетплейсы"
    const expenseUsers = await dbAll("SELECT DISTINCT user_id FROM categories WHERE type = 'expense' AND user_id IS NOT NULL");
    for (const u of expenseUsers) {
        const hasMp = await dbGet(
            "SELECT id FROM categories WHERE user_id = ? AND type = 'expense' AND name = 'Маркетплейсы'",
            [u.user_id]
        );
        if (!hasMp) {
            await dbRun(
                "INSERT INTO categories (user_id, name, type, created_at) VALUES (?, 'Маркетплейсы', 'expense', ?)",
                [u.user_id, now]
            );
        }
    }

    // 2. Переносим все расходы "Интернет" в "Коммуналка"
    await dbRun(
        "UPDATE transactions SET category = 'Коммуналка', tag = 'Обязательные' WHERE type = 'expense' AND category = 'Интернет'"
    );

    // 3. Переносим все расходы с комментарием "пиндодо" (в любом регистре) в "Маркетплейсы"
    const allExpenses = await dbAll(
        "SELECT id, comment FROM transactions WHERE type = 'expense' AND comment IS NOT NULL"
    );
    for (const tx of allExpenses) {
        if (String(tx.comment).toLowerCase().includes('пиндодо')) {
            await dbRun(
                "UPDATE transactions SET category = 'Маркетплейсы', tag = 'Товары' WHERE id = ?",
                [tx.id]
            );
        }
    }

    // 4. Обновляем обученные ключевые слова
    await dbRun("UPDATE keywords SET category = 'Коммуналка' WHERE category = 'Интернет'");
    const allKeywords = await dbAll("SELECT keyword FROM keywords WHERE keyword IS NOT NULL");
    for (const kw of allKeywords) {
        if (String(kw.keyword).toLowerCase().includes('пиндодо')) {
            await dbRun("UPDATE keywords SET category = 'Маркетплейсы' WHERE keyword = ?", [kw.keyword]);
        }
    }

    await setSetting('migrate_cats_marketplaces_v1', '1');
    console.log('✅ Миграция категорий (Интернет -> Коммуналка, Пиндодо -> Маркетплейсы) завершена.');
}

// Обертки
const dbRun = (sql, params = []) => new Promise((resolve, reject) => db.run(sql, params, function(e) { e ? reject(e) : resolve(this) }));
const dbAll = (sql, params = []) => new Promise((resolve, reject) => db.all(sql, params, (e, r) => e ? reject(e) : resolve(r)));
const dbGet = (sql, params = []) => new Promise((resolve, reject) => db.get(sql, params, (e, r) => e ? reject(e) : resolve(r)));

// --- БИЗНЕС-ЛОГИКА ---

// Счета
async function ensureMainAccount(userId) {
    try { await dbRun('INSERT OR IGNORE INTO accounts (user_id, name, balance) VALUES (?, ?, ?)', [userId, 'Основной', 0]); } catch (e) {}
}

async function getBalances(userId) {
    const accountsList = await dbAll('SELECT name, is_deposit, rate, term_date, bank_name, start_date FROM accounts WHERE user_id = ?', [userId]);
    const balances = {};
    accountsList.forEach(a => balances[a.name] = 0);
    if (!balances['Основной']) balances['Основной'] = 0;

    const transactions = await dbAll('SELECT type, amount, source_account, target_account FROM transactions WHERE user_id = ?', [userId]);
    transactions.forEach(t => {
        if (t.type === 'income' && t.target_account) balances[t.target_account] = (balances[t.target_account] || 0) + t.amount;
        else if (t.type === 'expense' && t.source_account) balances[t.source_account] = (balances[t.source_account] || 0) - t.amount;
        else if (t.type === 'transfer') {
            if (t.source_account) balances[t.source_account] = (balances[t.source_account] || 0) - t.amount;
            if (t.target_account) balances[t.target_account] = (balances[t.target_account] || 0) + t.amount;
        }
    });
    return { balances, accountsList };
}

// Транзакции
async function addTransaction(data) {
    const { 
        userId, type, amount, category, tag, comment, 
        sourceAccount, targetAccount, lesson_type,
        receipt_id = null 
        // date отсюда убрали, чтобы не мешался
    } = data;

    // Создаем переменную txDate (которую ты используешь в массиве ниже)
    // Берем либо дату из объекта data, либо текущую
    const txDate = data.date || new Date().toISOString();

    return new Promise((resolve, reject) => {
        db.run(
            `INSERT INTO transactions 
            (user_id, type, amount, category, tag, comment, source_account, target_account, lesson_type, receipt_id, date) 
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, 
            [
                userId, type, amount, category, tag, comment, 
                sourceAccount, targetAccount, lesson_type, 
                receipt_id, 
                txDate // <--- Теперь эта переменная существует и она правильная
            ], 
            function (err) {
                if (err) return reject(err);
                // Тут у тебя должен быть вызов updateBalance, не забудь его раскомментить в реальном коде
                resolve({ lastID: this.lastID });
            }
        );
    });
}

// Статистика
async function getPeriodStats(userId, startDate) {
    const rows = await dbAll(`SELECT type, amount FROM transactions WHERE user_id = ? AND type IN ('income', 'expense') AND date >= ?`, [userId, startDate]);
    let income = 0, expense = 0;
    rows.forEach(t => {
        if (t.type === 'income') income += t.amount;
        else expense += t.amount;
    });
    return { income, expense };
}

async function getCategoryStats(userId, startDate) {
    const rows = await dbAll(`SELECT category, amount FROM transactions WHERE user_id = ? AND type = 'expense' AND date >= ?`, [userId, startDate]);
    const stats = {};
    rows.forEach(r => {
        stats[r.category] = (stats[r.category] || 0) + r.amount;
    });
    return stats;
}

// Календарь и Долги
async function isEventProcessed(eventId) {
    const row = await dbGet('SELECT event_id FROM processed_events WHERE event_id = ?', [eventId]);
    return !!row;
}
async function markEventProcessed(eventId, summary, status) {
    const date = new Date().toISOString();
    await dbRun('INSERT OR REPLACE INTO processed_events (event_id, summary, date, status) VALUES (?, ?, ?, ?)', [eventId, summary, date, status]);
}
async function addDebt(userId, studentName, subject, amount, eventId) {
    const date = new Date().toISOString();
    await dbRun('INSERT INTO debts (user_id, student_name, subject, amount, date, event_id) VALUES (?, ?, ?, ?, ?, ?)', 
        [userId, studentName, subject, amount, date, eventId]);
}
async function getDebts(userId) {
    return dbAll('SELECT * FROM debts WHERE user_id = ? AND is_paid = 0', [userId]);
}

// Чеки и Категоризация
async function getProductCategory(rawName) {
    const cleanName = rawName.trim(); 
    const row = await dbGet('SELECT category FROM product_mappings WHERE raw_name = ?', [cleanName]);
    return row ? row.category : null;
}
async function learnProductCategory(rawName, category) {
    const cleanName = rawName.trim();
    await dbRun('INSERT OR REPLACE INTO product_mappings (raw_name, category) VALUES (?, ?)', [cleanName, category]);
}
async function saveReceiptItems(transactionId, shopName, items, dateStr) {
    const date = dateStr || new Date().toISOString();
    for (const item of items) {
        await dbRun(
            `INSERT INTO receipt_items (transaction_id, item_name, price, quantity, shop_name, date) VALUES (?, ?, ?, ?, ?, ?)`,
            [transactionId, item.name, item.price, 1, shopName, date]
        );
    }
}
async function getCategoryByComment(comment) {
    if (!comment) return null;
    const cleanComment = comment.trim().toLowerCase();
    const row = await dbGet('SELECT category FROM keywords WHERE keyword = ?', [cleanComment]);
    return row ? row.category : null;
}
async function learnKeyword(comment, category) {
    if (!comment) return;
    const cleanComment = comment.trim().toLowerCase();
    if (cleanComment.length > 50) return;
    await dbRun('INSERT OR REPLACE INTO keywords (keyword, category) VALUES (?, ?)', [cleanComment, category]);
}
async function wasInterestPaidThisMonth(userId, accountName) {
    const now = new Date();
    const currentMonth = now.toISOString().slice(0, 7); 
    const row = await dbGet(
        `SELECT id FROM transactions WHERE user_id = ? AND category = 'Проценты' AND target_account = ? AND date LIKE ?`, 
        [userId, accountName, `${currentMonth}%`]
    );
    return !!row;
}

// --- УЧЕНИКИ ---
async function getStudents(userId, options = {}) {
    const includeInactive = typeof options === 'boolean' ? options : !!options.includeInactive;
    if (includeInactive) {
        return dbAll('SELECT * FROM students WHERE user_id = ? ORDER BY COALESCE(is_active, 1) DESC, name ASC', [userId]);
    }
    return dbAll('SELECT * FROM students WHERE user_id = ? AND COALESCE(is_active, 1) = 1 ORDER BY name ASC', [userId]);
}

async function addStudent(userId, data) {
    const {
        name, subject, parents, school, grade, teacher, phone, address, notes, parent_phone,
        lessons_per_week, schedule_days, price, is_active, payment_mode,
        subscription_lessons_total, subscription_lessons_left, subscription_price
    } = data;
    return dbRun(
        `INSERT INTO students (user_id, name, subject, parents, school, grade, teacher, phone, address, notes, parent_phone, lessons_per_week, schedule_days, price, is_active, payment_mode, subscription_lessons_total, subscription_lessons_left, subscription_price) 
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
            userId, name, subject, parents, school, grade, teacher, phone, address, notes, parent_phone,
            lessons_per_week || 0, schedule_days || '', price || 4000,
            is_active === undefined ? 1 : (is_active ? 1 : 0),
            payment_mode || 'single',
            parseInt(subscription_lessons_total) || 0,
            parseInt(subscription_lessons_left) || 0,
            parseFloat(subscription_price) || 0
        ]
    );
}

async function updateStudent(data) {
    const {
        id, name, subject, parents, school, grade, teacher, phone, address, notes, parent_phone,
        lessons_per_week, schedule_days, price, is_active, payment_mode,
        subscription_lessons_total, subscription_lessons_left, subscription_price
    } = data;
    return dbRun(
        `UPDATE students SET name=?, subject=?, parents=?, school=?, grade=?, teacher=?, phone=?, address=?, notes=?, parent_phone=?, lessons_per_week=?, schedule_days=?, price=?, is_active=?, payment_mode=?, subscription_lessons_total=?, subscription_lessons_left=?, subscription_price=?
         WHERE id=?`,
        [
            name, subject, parents, school, grade, teacher, phone, address, notes, parent_phone,
            lessons_per_week || 0, schedule_days || '', price || 4000,
            is_active === undefined ? 1 : (is_active ? 1 : 0),
            payment_mode || 'single',
            parseInt(subscription_lessons_total) || 0,
            parseInt(subscription_lessons_left) || 0,
            parseFloat(subscription_price) || 0,
            id
        ]
    );
}

async function setStudentActive(userId, studentId, isActive) {
    return dbRun('UPDATE students SET is_active = ? WHERE id = ? AND user_id = ?', [isActive ? 1 : 0, studentId, userId]);
}

async function purchaseStudentSubscription(userId, { studentId, lessonsCount, amount, date, comment }) {
    const student = await dbGet('SELECT * FROM students WHERE id = ? AND user_id = ?', [studentId, userId]);
    if (!student) throw new Error('Ученик не найден');

    const count = parseInt(lessonsCount);
    const totalAmount = parseFloat(amount);
    if (!count || count <= 0) throw new Error('Количество уроков должно быть больше 0');
    if (isNaN(totalAmount) || totalAmount < 0) throw new Error('Некорректная сумма абонемента');

    const txDate = date || new Date().toISOString();
    const txComment = comment || `Абонемент (${count} ур.)`;

    if (totalAmount > 0) {
        await addTransaction({
            userId,
            type: 'income',
            amount: totalAmount,
            category: 'Репетиторство',
            tag: `Ученик: ${student.name}`,
            comment: txComment,
            sourceAccount: null,
            targetAccount: 'Основной',
            lesson_type: 'subscription',
            date: txDate
        });
    }

    const currentLeft = parseInt(student.subscription_lessons_left) || 0;
    const newLeft = currentLeft + count;

    await dbRun(
        `UPDATE students
         SET payment_mode = 'subscription',
             subscription_lessons_total = ?,
             subscription_lessons_left = ?,
             subscription_price = ?
         WHERE id = ? AND user_id = ?`,
        [count, newLeft, totalAmount, student.id, userId]
    );

    await dbRun(
        `INSERT INTO student_subscriptions (user_id, student_id, student_name, lessons_count, amount, comment, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [userId, student.id, student.name, count, totalAmount, txComment, txDate]
    );

    return dbGet('SELECT * FROM students WHERE id = ?', [student.id]);
}

async function consumeSubscriptionLesson(userId, studentId, { summary, date, eventId } = {}) {
    const student = await dbGet('SELECT * FROM students WHERE id = ? AND user_id = ?', [studentId, userId]);
    if (!student) throw new Error('Ученик не найден');

    const currentLeft = parseInt(student.subscription_lessons_left) || 0;
    if (currentLeft <= 0) {
        return { ok: false, student, lessonsLeft: 0 };
    }

    const lessonsLeft = currentLeft - 1;
    await dbRun(
        'UPDATE students SET subscription_lessons_left = ? WHERE id = ? AND user_id = ?',
        [lessonsLeft, student.id, userId]
    );

    await addLessonHistory({
        userId,
        studentId: student.id,
        studentName: student.name,
        date: date || new Date().toISOString(),
        status: 'completed_subscription',
        reason: summary || 'Абонемент',
        lostIncome: 0,
        eventId: eventId || null
    });

    return { ok: true, student: { ...student, subscription_lessons_left: lessonsLeft }, lessonsLeft };
}

async function deleteStudent(id) {
    return dbRun('DELETE FROM students WHERE id = ?', [id]);
}
async function getStudentStats(userId, studentName) {
    return dbAll(
        `SELECT * FROM transactions WHERE user_id = ? AND type = 'income' AND tag = ? ORDER BY date DESC`, 
        [userId, `Ученик: ${studentName}`]
    );
}

// --- СПИСОК ПОКУПОК ---

async function getShoppingList(userId) {
    return new Promise((resolve, reject) => {
        // Фильтруем по user_id
        db.all(
            "SELECT *, item_name AS title FROM shopping_list WHERE user_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, id DESC", 
            [userId], 
            (err, rows) => {
                if (err) reject(err);
                else {
                    const fixedRows = rows.map(r => ({
                        ...r,
                        title: r.title || r.item_name, 
                        is_bought: r.is_bought, 
                        is_done: r.is_bought,           
                        checked: !!r.is_bought,       
                        status: r.is_bought ? 'bought' : 'active' 
                    }));
                    resolve(fixedRows);
                }
            }
        );
    });
}

// Функция принимает объект, так как сервер шлет объект data
async function addShoppingItem(userId, data) {
    const title = data.title || data.text || data.item_name; 
    const type = data.type || 'buy';
    const price = data.price_estimate || 0;

    if (!title) return;

    const now = new Date().toISOString();
    return dbRun(
        'INSERT INTO shopping_list (user_id, item_name, is_bought, type, price_estimate, created_at) VALUES (?, ?, 0, ?, ?, ?)', 
        [userId, title, type, price, now]
    );
}

async function updateShoppingStatus(id, isBought) {
    const now = new Date().toISOString();
    const completedAt = isBought ? now : null;
    
    // Принудительно приводим к числу (0 или 1), чтобы SQLite не тупил
    const val = isBought ? 1 : 0;

    return new Promise((resolve, reject) => {
        db.run(
            'UPDATE shopping_list SET is_bought = ?, completed_at = ? WHERE id = ?', 
            [val, completedAt, id],
            function (err) {
                if (err) {
                    console.error('❌ DB Update Error:', err);
                    reject(err);
                } else {
                    console.log(`✅ Updated ID ${id}: set is_bought = ${val}, changed: ${this.changes}`);
                    resolve({ id: this.lastID, changes: this.changes });
                }
            }
        );
    });
}

async function deleteShoppingItem(id) {
    const now = new Date().toISOString();
    return dbRun('UPDATE shopping_list SET deleted_at = ? WHERE id = ?', [now, id]);
}

async function reorderShoppingList(ids) {
    const promises = ids.map((id, index) => {
        return dbRun("UPDATE shopping_list SET sort_order = ? WHERE id = ?", [index, id]);
    });
    return Promise.all(promises);
}

// --- КОММУНАЛКА ---
const DEFAULT_UTILITY_FIXED = {
    'Мусор': 480,
    'ОСИ Управление': 1575,
    'ОСИ Накопление': 567,
    'Домофон': 420,
    'Казахтелеком': 4998
};

async function migrateUtilitiesDefaults() {
    const done = await getSetting('migrate_utilities_v3', null);
    if (done === '1') return;

    // Парсим "Хол: X, Гор: Y" в структурированные колонки у старых записей воды
    const waterRows = await dbAll(
        "SELECT id, comment FROM utility_readings WHERE service = 'Кызылжар су' AND reading_cold IS NULL AND comment IS NOT NULL"
    );
    for (const row of waterRows) {
        const mCold = String(row.comment).match(/Хол:\s*([0-9.,]+)/i);
        const mHot = String(row.comment).match(/Гор:\s*([0-9.,]+)/i);
        const cold = mCold ? parseFloat(mCold[1].replace(',', '.')) : null;
        const hot = mHot ? parseFloat(mHot[1].replace(',', '.')) : null;
        if (cold !== null || hot !== null) {
            await dbRun(
                "UPDATE utility_readings SET reading_cold = ?, reading_hot = ? WHERE id = ?",
                [cold, hot, row.id]
            );
        }
    }

    // Старые записи с суммой помечаем как amount_is_manual = 1, чтобы пересчёт цепочки не затёр квитанции
    await dbRun(
        "UPDATE utility_readings SET amount_is_manual = 1 WHERE CAST(amount AS REAL) > 0 AND (amount_is_manual IS NULL OR amount_is_manual = 0)"
    );

    // Создаём стартовый профиль тарифов пользователям с записями или админам, если тарифов ещё нет
    const userIds = await dbAll("SELECT DISTINCT user_id FROM utility_readings WHERE user_id IS NOT NULL");
    const admins = await dbAll("SELECT telegram_id FROM users WHERE role = 'admin' AND telegram_id IS NOT NULL");
    const targets = new Set([
        ...userIds.map(u => u.user_id),
        ...admins.map(a => a.telegram_id)
    ]);

    for (const uid of targets) {
        const hasTariff = await dbGet("SELECT id FROM utility_tariffs WHERE user_id = ? LIMIT 1", [uid]);
        if (!hasTariff) {
            await saveUtilityTariff(uid, {
                name: 'Тариф 2025 (Базовый)',
                effective_from: '2025-01',
                light_rate: 24.5,
                water_cold_rate: 100,
                water_hot_rate: 0,
                water_sewer_rate: 0,
                gas_rate: 0,
                fixed: { ...DEFAULT_UTILITY_FIXED }
            });
        }
    }

    await setSetting('migrate_utilities_v3', '1');
}

async function getUtilityTariffs(userId) {
    const rows = await dbAll(
        "SELECT * FROM utility_tariffs WHERE user_id = ? ORDER BY effective_from DESC, id DESC",
        [userId]
    );
    return rows.map(r => {
        let fixed = { ...DEFAULT_UTILITY_FIXED };
        try {
            if (r.fixed_json) {
                const parsed = JSON.parse(r.fixed_json);
                delete parsed['Горгаз'];
                fixed = { ...DEFAULT_UTILITY_FIXED, ...parsed };
            }
        } catch (e) {}
        return { ...r, fixed };
    });
}

async function saveUtilityTariff(userId, data) {
    const {
        id, name, effective_from, light_rate, water_cold_rate, water_hot_rate, water_sewer_rate, gas_rate, fixed
    } = data;
    const cleanName = String(name || 'Тариф').trim();
    const eff = String(effective_from || '').trim();
    const cleanFixed = { ...(fixed || DEFAULT_UTILITY_FIXED) };
    delete cleanFixed['Горгаз'];
    const fixedJson = JSON.stringify(cleanFixed);
    const now = new Date().toISOString();

    let savedId = id;
    if (id) {
        await dbRun(
            `UPDATE utility_tariffs
             SET name = ?, effective_from = ?, light_rate = ?, water_cold_rate = ?, water_hot_rate = ?, water_sewer_rate = ?, gas_rate = ?, fixed_json = ?
             WHERE id = ? AND user_id = ?`,
            [
                cleanName, eff,
                parseFloat(light_rate) || 0,
                parseFloat(water_cold_rate) || 0,
                parseFloat(water_hot_rate) || 0,
                parseFloat(water_sewer_rate) || 0,
                parseFloat(gas_rate) || 0,
                fixedJson, id, userId
            ]
        );
    } else {
        const res = await dbRun(
            `INSERT INTO utility_tariffs
             (user_id, name, effective_from, light_rate, water_cold_rate, water_hot_rate, water_sewer_rate, gas_rate, fixed_json, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                userId, cleanName, eff,
                parseFloat(light_rate) || 0,
                parseFloat(water_cold_rate) || 0,
                parseFloat(water_hot_rate) || 0,
                parseFloat(water_sewer_rate) || 0,
                parseFloat(gas_rate) || 0,
                fixedJson, now
            ]
        );
        savedId = res.lastID;
    }
    await recalculateUtilityChain(userId);
    return dbGet("SELECT * FROM utility_tariffs WHERE id = ?", [savedId]);
}

async function deleteUtilityTariff(userId, id) {
    return dbRun("DELETE FROM utility_tariffs WHERE id = ? AND user_id = ?", [id, userId]);
}

async function getUtilityReadings(userId) {
    return dbAll("SELECT * FROM utility_readings WHERE user_id = ? ORDER BY date DESC, id ASC", [userId]);
}

async function addUtilityReading(userId, data) {
    const {
        date, service, reading, amount, comment,
        consumption, tariff_price, calculated_amount, tariff_id,
        reading_cold, reading_hot, consumption_cold, consumption_hot, amount_is_manual
    } = data;
    const numAmount = parseFloat(amount) || 0;
    const numReading = reading !== undefined && reading !== '' && reading !== null ? parseFloat(reading) : 0;
    const numCons = consumption !== undefined && consumption !== '' && consumption !== null ? parseFloat(consumption) : null;
    const numTariff = tariff_price !== undefined && tariff_price !== '' && tariff_price !== null ? parseFloat(tariff_price) : null;
    const numCalc = calculated_amount !== undefined && calculated_amount !== '' && calculated_amount !== null ? parseFloat(calculated_amount) : null;
    const numCold = reading_cold !== undefined && reading_cold !== '' && reading_cold !== null ? parseFloat(reading_cold) : null;
    const numHot = reading_hot !== undefined && reading_hot !== '' && reading_hot !== null ? parseFloat(reading_hot) : null;
    const numConsCold = consumption_cold !== undefined && consumption_cold !== '' && consumption_cold !== null ? parseFloat(consumption_cold) : null;
    const numConsHot = consumption_hot !== undefined && consumption_hot !== '' && consumption_hot !== null ? parseFloat(consumption_hot) : null;
    const manualFlag = amount_is_manual ? 1 : 0;

    return dbRun(
        `INSERT INTO utility_readings
         (user_id, date, service, reading, amount, comment, meter_value, consumption, tariff_price, total_cost, calculated_amount, tariff_id, reading_cold, reading_hot, consumption_cold, consumption_hot, amount_is_manual)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
            userId, date, service, numReading, numAmount, comment || '',
            numReading, numCons, numTariff, numAmount, numCalc, tariff_id || null,
            numCold, numHot, numConsCold, numConsHot, manualFlag
        ]
    );
}

function pickTariffForDate(tariffs, tariffId, dateStr) {
    if (!tariffs || !tariffs.length) return null;
    if (tariffId) {
        const byId = tariffs.find(t => t.id === tariffId);
        if (byId) return byId;
    }
    const sorted = [...tariffs].sort((a, b) => String(b.effective_from || '').localeCompare(String(a.effective_from || '')));
    return sorted.find(t => !t.effective_from || t.effective_from <= dateStr) || sorted[sorted.length - 1];
}

async function recalculateUtilityChain(userId) {
    const [rows, tariffs] = await Promise.all([
        dbAll("SELECT * FROM utility_readings WHERE user_id = ? ORDER BY date ASC, id ASC", [userId]),
        getUtilityTariffs(userId)
    ]);

    const prevMeter = { 'СК РЭК': null, 'Горгаз': null };
    let prevCold = null;
    let prevHot = null;
    const hotDeltaByMonth = new Map();

    // Проход 1: Свет, Вода (Кызылжар су), Газ (Горгаз)
    for (const r of rows) {
        const tariff = pickTariffForDate(tariffs, r.tariff_id, r.date);
        if (r.service === 'СК РЭК' || r.service === 'Горгаз') {
            const cur = (r.reading !== null && r.reading !== undefined && r.reading !== '') ? parseFloat(r.reading) : null;
            const rate = tariff ? parseFloat(r.service === 'СК РЭК' ? tariff.light_rate : tariff.gas_rate) || 0 : 0;
            let cons = null;
            let calc = null;
            if (cur !== null && prevMeter[r.service] !== null && cur >= prevMeter[r.service]) {
                cons = Math.round((cur - prevMeter[r.service]) * 100) / 100;
                if (rate > 0) calc = Math.round(cons * rate);
            }
            if (cur !== null) prevMeter[r.service] = cur;

            const newAmount = (!r.amount_is_manual && calc !== null) ? calc : (parseFloat(r.amount) || 0);
            await dbRun(
                "UPDATE utility_readings SET consumption = ?, tariff_price = ?, calculated_amount = ?, amount = ?, total_cost = ? WHERE id = ?",
                [cons, rate || null, calc, newAmount, newAmount, r.id]
            );
        } else if (r.service === 'Кызылжар су') {
            const curCold = (r.reading_cold !== null && r.reading_cold !== undefined && r.reading_cold !== '') ? parseFloat(r.reading_cold) : null;
            const curHot = (r.reading_hot !== null && r.reading_hot !== undefined && r.reading_hot !== '') ? parseFloat(r.reading_hot) : null;
            const consCold = (curCold !== null && prevCold !== null && curCold >= prevCold) ? Math.round((curCold - prevCold) * 100) / 100 : null;
            const consHot = (curHot !== null && prevHot !== null && curHot >= prevHot) ? Math.round((curHot - prevHot) * 100) / 100 : null;
            if (curCold !== null) prevCold = curCold;
            if (curHot !== null) prevHot = curHot;
            if (consHot !== null) hotDeltaByMonth.set(r.date, consHot);

            const waterRate = tariff ? ((parseFloat(tariff.water_cold_rate) || 0) + (parseFloat(tariff.water_sewer_rate) || 0)) : 0;
            let calc = null;
            if (waterRate > 0 && (consCold !== null || consHot !== null)) {
                calc = Math.round(((consCold || 0) + (consHot || 0)) * waterRate);
            }
            const newAmount = (!r.amount_is_manual && calc !== null) ? calc : (parseFloat(r.amount) || 0);
            await dbRun(
                "UPDATE utility_readings SET consumption_cold = ?, consumption_hot = ?, consumption = ?, tariff_price = ?, calculated_amount = ?, amount = ?, total_cost = ? WHERE id = ?",
                [consCold, consHot, (consCold !== null || consHot !== null) ? Math.round(((consCold || 0) + (consHot || 0)) * 100) / 100 : null, waterRate || null, calc, newAmount, newAmount, r.id]
            );
        }
    }

    // Проход 2: ПТС (Нагрев ГВС из Δгор * water_hot_rate + Отопление из r.reading)
    for (const r of rows) {
        if (r.service !== 'ПТС') continue;
        const tariff = pickTariffForDate(tariffs, r.tariff_id, r.date);
        const heatRate = tariff ? (parseFloat(tariff.water_hot_rate) || 0) : 0;
        const hotCons = hotDeltaByMonth.get(r.date) ?? null;
        const heatingOnly = parseFloat(r.reading) || 0;
        const waterHeatCost = (hotCons !== null && heatRate > 0) ? Math.round(hotCons * heatRate) : 0;
        const calc = (heatingOnly > 0 || waterHeatCost > 0) ? Math.round(heatingOnly + waterHeatCost) : null;
        const newAmount = (!r.amount_is_manual && calc !== null) ? calc : (parseFloat(r.amount) || 0);
        await dbRun(
            "UPDATE utility_readings SET consumption = ?, tariff_price = ?, calculated_amount = ?, amount = ?, total_cost = ? WHERE id = ?",
            [hotCons, heatRate || null, calc, newAmount, newAmount, r.id]
        );
    }
}

async function saveUtilityMonth(userId, { date, tariffId, items }) {
    if (!date || !/^\d{4}-\d{2}$/.test(date)) {
        throw new Error('Некорректный формат месяца (ожидается YYYY-MM)');
    }
    await dbRun("DELETE FROM utility_readings WHERE user_id = ? AND date = ?", [userId, date]);
    for (const item of (items || [])) {
        const hasAmount = parseFloat(item.amount) > 0;
        const hasMeter = item.reading !== '' && item.reading !== null && item.reading !== undefined;
        const hasWater = (item.reading_cold !== '' && item.reading_cold !== null && item.reading_cold !== undefined)
            || (item.reading_hot !== '' && item.reading_hot !== null && item.reading_hot !== undefined);
        if (hasAmount || hasMeter || hasWater) {
            await addUtilityReading(userId, {
                ...item,
                date,
                tariff_id: tariffId || null
            });
        }
    }
    await recalculateUtilityChain(userId);
    return true;
}

async function deleteUtilityMonth(userId, date) {
    await dbRun("DELETE FROM utility_readings WHERE user_id = ? AND date = ?", [userId, date]);
    await recalculateUtilityChain(userId);
    return true;
}

async function deleteUtilityReading(id, userId = null) {
    if (userId) {
        return dbRun("DELETE FROM utility_readings WHERE id = ? AND user_id = ?", [id, userId]);
    }
    return dbRun("DELETE FROM utility_readings WHERE id = ?", [id]);
}

// --- ПРОЧЕЕ ---
async function getLessonCount(userId, monthStr) {
    const txRes = await dbGet(
        `SELECT COUNT(*) as count FROM transactions 
         WHERE user_id = ? AND type = 'income' AND category = 'Репетиторство'
         AND COALESCE(lesson_type, 'regular') != 'subscription' AND date LIKE ?`, 
        [userId, `${monthStr}%`]
    );
    const subRes = await dbGet(
        `SELECT COUNT(*) as count FROM lesson_history
         WHERE user_id = ? AND status = 'completed_subscription' AND date LIKE ?`,
        [userId, `${monthStr}%`]
    );
    return (txRes ? txRes.count : 0) + (subRes ? subRes.count : 0);
}

async function payDebt(debtId) {
    const debt = await dbGet('SELECT * FROM debts WHERE id = ?', [debtId]);
    if (!debt) throw new Error('Долг не найден');
    await addTransaction({
        userId: debt.user_id,
        type: 'income',
        amount: debt.amount,
        category: 'Репетиторство',
        tag: `Ученик: ${debt.student_name}`,
        comment: debt.subject,
        sourceAccount: null,
        targetAccount: 'Основной'
    });
    await dbRun('UPDATE debts SET is_paid = 1 WHERE id = ?', [debtId]);
    return true;
}

// --- СПИСОК ДЕЛ (TO-DO) ---
async function getTodos(userId) {
    return new Promise((resolve, reject) => {
        db.all("SELECT * FROM todos WHERE user_id = ? AND deleted_at IS NULL", [userId], (err, rows) => {
            if (err) reject(err);
            else resolve(rows);
        });
    });
}

async function addTodo(userId, text, period) {
    const p = period || 'urgent';
    const now = new Date().toISOString();
    return dbRun(
        'INSERT INTO todos (user_id, text, is_done, period, created_at) VALUES (?, ?, 0, ?, ?)', 
        [userId, text, p, now]
    );
}

async function toggleTodo(id, isDone) {
    const now = new Date().toISOString();
    const completedAt = isDone ? now : null;
    return dbRun(
        'UPDATE todos SET is_done = ?, completed_at = ? WHERE id = ?', 
        [isDone, completedAt, id]
    );
}

async function deleteTodo(id) {
    const now = new Date().toISOString();
    return dbRun('UPDATE todos SET deleted_at = ? WHERE id = ?', [now, id]);
}

// --- ИСТОРИЯ УРОКОВ ---
async function addLessonHistory(data) {
    const { userId, studentId, studentName, date, status, reason, lostIncome, eventId } = data;
    return dbRun(
        `INSERT INTO lesson_history (user_id, student_id, student_name, date, status, reason, lost_income, event_id) 
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [userId || null, studentId || null, studentName, date, status, reason, lostIncome || 0, eventId || null]
    );
}

async function checkLessonHistoryExists(studentName, dateStr) {
    const row = await dbGet(
        `SELECT id FROM lesson_history WHERE student_name = ? AND date LIKE ?`, 
        [studentName, `${dateStr}%`]
    );
    return !!row;
}

// Вспомогательная функция для определения автотега по категории
function getAutoTag(category) {
    if (!category) return 'Разное';
    // Проверяем, есть ли такой ключ в AUTO_TAGS
    if (config.AUTO_TAGS && config.AUTO_TAGS[category]) {
        return config.AUTO_TAGS[category];
    }
    return 'Разное'; // Если совпадений нет
}

async function createReceipt(userId, data, photoFileId) {
    const created = new Date().toISOString();
    
    // 1. Создаем запись чека (Здесь сохраняем магазин для будущей аналитики)
    return new Promise((resolve, reject) => {
        db.run(
            `INSERT INTO receipts (user_id, shop_name, shop_address, date, total_sum, calculated_sum, item_count, discount, raw_json, photo_file_id, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                userId, 
                data.shop.name || 'Магазин',     
                data.shop.address || '',         
                data.date, 
                data.meta.total_receipt, 
                data.meta.total_calculated, 
                data.items.length, 
                data.meta.discount || 0, 
                JSON.stringify(data), 
                photoFileId, 
                created
            ],
            async function (err) {
                if (err) return reject(err);
                
                const receiptId = this.lastID;

                // 2. Создаем транзакции для каждого товара
                try {
                    for (const item of data.items) {
                        // 🔥 АВТО-ТЕГ: Берем категорию товара и ищем ей пару в конфиге
                        const autoTag = getAutoTag(item.category);

                        await addTransaction({
                            userId,
                            type: 'expense',
                            amount: item.sum,
                            category: item.category, // Категория от ИИ (напр. "Молочка")
                            tag: autoTag,            // Тег из конфига (напр. "Еда") или "Разное"
                            comment: `${item.name} (${item.qty} шт)`,
                            sourceAccount: 'Основной',
                            targetAccount: null,
                            date: data.date,
                            receipt_id: receiptId
                        });
                    }
                    resolve(receiptId);
                } catch (txErr) {
                    reject(txErr);
                }
            }
        );
    });
}

const pendingIncomeCategorySeeds = new Map();

async function ensureDefaultIncomeCategories(userId) {
    if (!userId) return [...config.DEFAULT_INCOME_CATEGORIES];

    if (pendingIncomeCategorySeeds.has(userId)) {
        return pendingIncomeCategorySeeds.get(userId);
    }

    const promise = (async () => {
        const existing = await dbAll(
            "SELECT name FROM categories WHERE user_id = ? AND type = 'income' ORDER BY id ASC",
            [userId]
        );
        if (existing.length > 0) {
            return existing.map(r => r.name);
        }

        const now = new Date().toISOString();
        for (const name of config.DEFAULT_INCOME_CATEGORIES) {
            await dbRun(
                "INSERT INTO categories (user_id, name, type, created_at) VALUES (?, ?, 'income', ?)",
                [userId, name, now]
            );
        }
        return [...config.DEFAULT_INCOME_CATEGORIES];
    })().finally(() => {
        pendingIncomeCategorySeeds.delete(userId);
    });

    pendingIncomeCategorySeeds.set(userId, promise);
    return promise;
}

// Получить категории пользователя (возвращает простой массив строк)
async function getUserCategories(userId, type = 'expense') {
    if (type === 'income') {
        return ensureDefaultIncomeCategories(userId);
    }
    const rows = await dbAll(
        "SELECT name FROM categories WHERE user_id = ? AND type = ? ORDER BY id ASC",
        [userId, type]
    );
    return rows.map(r => r.name);
}

// (На будущее) Добавить новую категорию
async function addCategory(userId, name, type = 'expense') {
    return dbRun(
        "INSERT INTO categories (user_id, name, type, created_at) VALUES (?, ?, ?, ?)",
        [userId, name, type, new Date().toISOString()]
    );
}

// Получить последние удаленные элементы (Дела + Покупки)
async function getArchivedItems(userId, limit = 15) {
    return new Promise((resolve, reject) => {
        const sql = `
            SELECT id, text AS title, 'todo' AS type, deleted_at FROM todos WHERE user_id = ? AND deleted_at IS NOT NULL
            UNION ALL
            SELECT id, item_name AS title, 'shop' AS type, deleted_at FROM shopping_list WHERE user_id = ? AND deleted_at IS NOT NULL
            ORDER BY deleted_at DESC LIMIT ?
        `;
        // Передаем userId дважды (для первого SELECT и для второго)
        db.all(sql, [userId, userId, limit], (err, rows) => {
            if (err) reject(err);
            else resolve(rows);
        });
    });
}

// Восстановить элемент
async function restoreItem(type, id) {
    if (type === 'todo') {
        // Убираем метку удаления
        return dbRun('UPDATE todos SET deleted_at = NULL WHERE id = ?', [id]);
    }
    if (type === 'shop') {
        // Восстанавливаем и сразу ставим статус "Не куплено" (is_bought = 0)
        return dbRun('UPDATE shopping_list SET deleted_at = NULL, is_bought = 0 WHERE id = ?', [id]);
    }
}

// --- УПРАВЛЕНИЕ ПОЛЬЗОВАТЕЛЯМИ ---

async function getUser(telegramId) {
    return dbGet('SELECT * FROM users WHERE telegram_id = ?', [telegramId]);
}

async function createUser(telegramId, username, firstName) {
    const now = new Date().toISOString();

    // 1. Создаем пользователя
    const result = await dbRun(
        'INSERT INTO users (telegram_id, username, first_name, created_at, is_approved) VALUES (?, ?, ?, ?, 0)', 
        [telegramId, username || '', firstName || 'Unknown', now]
    );

    const newUserId = result.lastID; // Получаем ID только что созданного юзера

    // 2. Стартовый набор категорий
    const DEFAULTS = [
        { name: 'Еда', type: 'expense' },
        { name: 'Транспорт', type: 'expense' },
        { name: 'Дом', type: 'expense' },
        { name: 'Здоровье', type: 'expense' },
        { name: 'Одежда', type: 'expense' },
        { name: 'Развлечения', type: 'expense' },
        { name: 'Образование', type: 'expense' },
        { name: 'Подарки', type: 'expense' },
        { name: 'Связь', type: 'expense' },
        { name: 'Кафе', type: 'expense' },
        { name: 'Спорт', type: 'expense' },
        ...config.DEFAULT_INCOME_CATEGORIES.map(name => ({ name, type: 'income' }))
    ];

    // 3. Записываем категории в базу (привязываем к telegramId, как и все остальные запросы)
    // Используем Promise.all, чтобы добавить их параллельно и быстро
    const promises = DEFAULTS.map(cat => 
        dbRun(
            'INSERT INTO categories (user_id, name, type, created_at) VALUES (?, ?, ?, ?)', 
            [telegramId, cat.name, cat.type, now]
        )
    );

    await Promise.all(promises);
    
    console.log(`👤 Новый пользователь (ID: ${newUserId}) создан, категории добавлены.`);
    
    return result;
}

async function approveUser(telegramId) {
    // Ставим is_approved = 1
    return dbRun('UPDATE users SET is_approved = 1 WHERE telegram_id = ?', [telegramId]);
}

async function addHealthRecord(userId, steps, weight) {
    const today = new Date().toISOString().split('T')[0]; // '2025-12-26'
    
    // Проверяем, есть ли уже запись за сегодня
    const existing = await dbGet('SELECT id FROM health_stats WHERE user_id = ? AND date = ?', [userId, today]);
    
    if (existing) {
        // Обновляем
        return dbRun('UPDATE health_stats SET steps = ?, weight = ? WHERE id = ?', [steps, weight, existing.id]);
    } else {
        // Создаем новую
        return dbRun(
            'INSERT INTO health_stats (user_id, date, steps, weight, created_at) VALUES (?, ?, ?, ?, ?)',
            [userId, today, steps, weight, new Date().toISOString()]
        );
    }
}

// --- УПРАВЛЕНИЕ ПРАВАМИ (МОДУЛИ) ---

async function getAllUsers() {
    return dbAll('SELECT id, telegram_id, first_name, username, role, modules FROM users ORDER BY id ASC');
}

function updateUserModules(telegramId, modules) {
    return new Promise((resolve, reject) => {
        db.run(
            'UPDATE users SET modules = ? WHERE telegram_id = ?', 
            [modules, telegramId], 
            (err) => {
                if (err) reject(err);
                else resolve(true);
            }
        );
    });
}

async function getUserModules(telegramId) {
    const user = await dbGet('SELECT modules, role FROM users WHERE telegram_id = ?', [telegramId]);
    if (!user) return ['finance']; // По умолчанию только финансы

    // Если поле пустое, даем базовый доступ
    if (!user.modules) return ['finance'];

    return user.modules.split(',').map(m => m.trim()).filter(Boolean);
}


async function addEnglishWord(userId, data) {
    const today = new Date().toISOString().split('T')[0];
    return dbRun(
        'INSERT INTO english_words (user_id, word, translation, definition, example, date) VALUES (?, ?, ?, ?, ?, ?)',
        [userId, data.word, data.translation, data.definition, data.example, today]
    );
}


// Получить настройку (или дефолт)
function getSetting(key, defaultValue = null) {
    return new Promise((resolve, reject) => {
        db.get('SELECT value FROM settings WHERE key = ?', [key], (err, row) => {
            if (err) reject(err);
            else resolve(row ? row.value : defaultValue);
        });
    });
}

// Сохранить настройку
function setSetting(key, value) {
    return new Promise((resolve, reject) => {
        // UPSERT (SQLite syntax: INSERT OR REPLACE)
        db.run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [key, String(value)], (err) => {
            if (err) reject(err);
            else resolve(true);
        });
    });
}

// Получить все настройки разом
function getAllSettings() {
    return new Promise((resolve, reject) => {
        db.all('SELECT * FROM settings', [], (err, rows) => {
            if (err) reject(err);
            else {
                const out = {};
                rows.forEach(r => out[r.key] = r.value);
                resolve(out);
            }
        });
    });
}

async function updateShoppingItem(userId, data) {
    // Исправление: явно берем price_estimate и type из пришедших данных
    const { id, title, url, price_estimate, type } = data;
    
    // Если вдруг пришло поле 'price', используем его как запасной вариант
    const finalPrice = price_estimate || data.price || 0;
    const finalType = ['buy', 'market', 'wish'].includes(type) ? type : 'buy';

    return dbRun(
        `UPDATE shopping_list 
         SET item_name = ?, type = ?, price_estimate = ?, url = ? 
         WHERE id = ? AND user_id = ?`,
        [title, finalType, finalPrice, url || '', id, userId]
    );
}




// 2. Добавь функцию для поиска пользователя по логину (username)
async function getUserByUsername(username) {
    return dbGet('SELECT * FROM users WHERE username = ?', [username]);
}

// 3. Добавь функцию установки пароля
async function setUserPassword(id, hashedPassword) {
    return dbRun('UPDATE users SET password = ? WHERE id = ?', [hashedPassword, id]);
}

// --- СПОРТ: ЛОГИ, СОБЫТИЯ И СТАТИСТИКА ---
async function logSportEvent(userId, date, exercise, delta, { isHang = 0, source = 'bot' } = {}) {
    const now = new Date().toISOString();
    const numDelta = parseInt(delta) || 0;
    const hangInc = isHang ? 1 : 0;

    await dbRun(
        `INSERT INTO sport_events (user_id, date, exercise, delta, is_hang, source, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [userId, date, exercise, numDelta, hangInc, source, now]
    );

    const existing = await dbGet(
        'SELECT id, count, hang_count FROM sport_logs WHERE user_id = ? AND date = ? AND exercise_name = ?',
        [userId, date, exercise]
    );

    if (existing) {
        const newCount = (existing.count || 0) + numDelta;
        const newHang = (existing.hang_count || 0) + hangInc;
        await dbRun(
            'UPDATE sport_logs SET count = ?, hang_count = ?, is_done = 1, updated_at = ? WHERE id = ?',
            [newCount, newHang, now, existing.id]
        );
    } else {
        await dbRun(
            `INSERT INTO sport_logs (user_id, exercise_name, date, count, is_done, hang_count, updated_at)
             VALUES (?, ?, ?, ?, 1, ?, ?)`,
            [userId, exercise, date, numDelta, hangInc, now]
        );
    }
}

async function undoLastSportEvent(userId, date, exercise) {
    const lastEv = await dbGet(
        'SELECT * FROM sport_events WHERE user_id = ? AND date = ? AND exercise = ? ORDER BY id DESC LIMIT 1',
        [userId, date, exercise]
    );
    if (!lastEv) return null;

    await dbRun('DELETE FROM sport_events WHERE id = ?', [lastEv.id]);

    const agg = await dbGet(
        `SELECT COUNT(*) as ev_cnt,
                COALESCE(SUM(delta), 0) as total_count,
                COALESCE(SUM(is_hang), 0) as total_hang
         FROM sport_events
         WHERE user_id = ? AND date = ? AND exercise = ?`,
        [userId, date, exercise]
    );

    const now = new Date().toISOString();
    if (!agg || agg.ev_cnt === 0) {
        await dbRun(
            'DELETE FROM sport_logs WHERE user_id = ? AND date = ? AND exercise_name = ?',
            [userId, date, exercise]
        );
    } else {
        await dbRun(
            'UPDATE sport_logs SET count = ?, hang_count = ?, is_done = 1, updated_at = ? WHERE user_id = ? AND date = ? AND exercise_name = ?',
            [agg.total_count, agg.total_hang, now, userId, date, exercise]
        );
    }

    return lastEv;
}

async function getSportDayStats(userId, date) {
    const [logs, events, isRest] = await Promise.all([
        dbAll('SELECT * FROM sport_logs WHERE user_id = ? AND date = ?', [userId, date]),
        dbAll(
            'SELECT exercise, COUNT(*) as sets_count, COALESCE(SUM(is_hang), 0) as hang_events FROM sport_events WHERE user_id = ? AND date = ? GROUP BY exercise',
            [userId, date]
        ),
        isRestDay(userId, date)
    ]);
    return { logs, events, isRest };
}

async function getSportPeriodStats(userId, startDate, endDate) {
    const rows = await dbAll(
        `SELECT exercise_name,
                COALESCE(SUM(count), 0) as total_count,
                COALESCE(SUM(hang_count), 0) as total_hang,
                COUNT(DISTINCT date) as active_days
         FROM sport_logs
         WHERE user_id = ? AND date >= ? AND date <= ?
           AND (count > 0 OR COALESCE(hang_count, 0) > 0)
         GROUP BY exercise_name`,
        [userId, startDate, endDate]
    );
    const activeRow = await dbGet(
        `SELECT COUNT(DISTINCT date) as total_days
         FROM sport_logs
         WHERE user_id = ? AND date >= ? AND date <= ?
           AND (count > 0 OR COALESCE(hang_count, 0) > 0)`,
        [userId, startDate, endDate]
    );
    const eventsRow = await dbGet(
        'SELECT COUNT(*) as total_sets FROM sport_events WHERE user_id = ? AND date >= ? AND date <= ?',
        [userId, startDate, endDate]
    );
    return {
        byExercise: rows,
        totalDays: activeRow ? activeRow.total_days : 0,
        totalSets: eventsRow ? eventsRow.total_sets : 0
    };
}

// --- СПОРТ: ВЫХОДНЫЕ ДНИ ---
async function addRestDay(userId, date, reason = 'Выходной') {
    const now = new Date().toISOString();
    return dbRun(
        'INSERT OR REPLACE INTO sport_rest_days (user_id, date, reason, created_at) VALUES (?, ?, ?, ?)',
        [userId, date, reason, now]
    );
}

async function removeRestDay(userId, date) {
    return dbRun('DELETE FROM sport_rest_days WHERE user_id = ? AND date = ?', [userId, date]);
}

async function isRestDay(userId, date) {
    const row = await dbGet('SELECT id FROM sport_rest_days WHERE user_id = ? AND date = ?', [userId, date]);
    return !!row;
}

async function getRestDays(userId, startDate = null) {
    if (startDate) {
        return dbAll('SELECT * FROM sport_rest_days WHERE user_id = ? AND date >= ? ORDER BY date ASC', [userId, startDate]);
    }
    return dbAll('SELECT * FROM sport_rest_days WHERE user_id = ? ORDER BY date DESC LIMIT 30', [userId]);
}

// Автоматически добавить воскресенья на месяц вперед
async function addSundaysAsRestDays(userId, monthsAhead = 1) {
    const today = new Date();
    const endDate = new Date(today);
    endDate.setMonth(endDate.getMonth() + monthsAhead);
    
    const sundays = [];
    const current = new Date(today);
    
    while (current <= endDate) {
        if (current.getDay() === 0) { // 0 = воскресенье
            sundays.push(current.toISOString().split('T')[0]);
        }
        current.setDate(current.getDate() + 1);
    }
    
    for (const sunday of sundays) {
        try {
            await addRestDay(userId, sunday, 'Воскресенье');
        } catch (e) {
            // Игнорируем дубликаты
        }
    }
    
    return sundays.length;
}

// --- СЧЕТЧИКИ ИСПОЛЬЗОВАНИЯ ---
// Увеличить счетчик для функции
async function incrementUsageCounter(userId, functionName, type = 'web') {
    const now = new Date().toISOString();
    return dbRun(
        'INSERT INTO usage_counters (user_id, function_name, type, count, last_used) VALUES (?, ?, ?, 1, ?) ON CONFLICT(user_id, function_name, type) DO UPDATE SET count = count + 1, last_used = ?',
        [userId, functionName, type, now, now]
    );
}

// Получить счетчики для пользователя
async function getUsageCounters(userId) {
    return dbAll('SELECT function_name, count, last_used FROM usage_counters WHERE user_id = ? ORDER BY count DESC', [userId]);
}

// Получить средние счетчики по всем пользователям
async function getAverageUsageCounters(type = null, startDate = null, endDate = null) {
    let where = '';
    const params = [];
    if (type) {
        where += 'WHERE type = ? ';
        params.push(type);
    }
    if (startDate) {
        where += where ? 'AND ' : 'WHERE ';
        where += 'last_used >= ? ';
        params.push(startDate);
    }
    if (endDate) {
        where += where ? 'AND ' : 'WHERE ';
        where += 'last_used <= ? ';
        params.push(endDate + 'T23:59:59');
    }
    return dbAll(`
        SELECT function_name, AVG(count) as avg_count, COUNT(user_id) as user_count
        FROM usage_counters
        ${where}
        GROUP BY function_name
        ORDER BY avg_count DESC
    `, params);
}

// Получить все счетчики для админки
async function getAllUsageCounters(type = null, startDate = null, endDate = null) {
    let where = '';
    const params = [];
    if (type) {
        where += 'WHERE uc.type = ? ';
        params.push(type);
    }
    if (startDate) {
        where += where ? 'AND ' : 'WHERE ';
        where += 'uc.last_used >= ? ';
        params.push(startDate);
    }
    if (endDate) {
        where += where ? 'AND ' : 'WHERE ';
        where += 'uc.last_used <= ? ';
        params.push(endDate + 'T23:59:59');
    }
    return dbAll(`
        SELECT u.first_name, uc.function_name, uc.count, uc.last_used, uc.type
        FROM usage_counters uc
        JOIN users u ON uc.user_id = u.telegram_id
        ${where}
        ORDER BY u.first_name, uc.count DESC
    `, params);
}

// --- EXPORTS ---
module.exports = {
    db, dbRun, dbAll, dbGet,
    ensureMainAccount, addTransaction, getBalances, getPeriodStats, getCategoryStats,
    isEventProcessed, markEventProcessed, addDebt, getDebts,
    getProductCategory, learnProductCategory, saveReceiptItems,
    getCategoryByComment, learnKeyword, wasInterestPaidThisMonth,
    getStudents, addStudent, updateStudent, deleteStudent, getStudentStats,
    setStudentActive, purchaseStudentSubscription, consumeSubscriptionLesson,

    // Покупки
    getShoppingList,
    addShoppingItem,
    updateShoppingStatus,
    deleteShoppingItem,
    reorderShoppingList,
    updateShoppingItem,

    getUtilityReadings, addUtilityReading, deleteUtilityReading,
    saveUtilityMonth, deleteUtilityMonth,
    getUtilityTariffs, saveUtilityTariff, deleteUtilityTariff,
    getLessonCount, payDebt,
    getTodos, addTodo, toggleTodo, deleteTodo,
    addLessonHistory, checkLessonHistoryExists,
    createReceipt,
    getUserCategories, addCategory,
    getArchivedItems, restoreItem,
    getUser, createUser, approveUser,
    addHealthRecord,
    getAllUsers, updateUserModules, getUserModules,
    addEnglishWord,
    getSetting, setSetting, getAllSettings,

    getUserByUsername, setUserPassword,

    // Спорт: логи, события, статистика и выходные дни
    logSportEvent, undoLastSportEvent, getSportDayStats, getSportPeriodStats,
    addRestDay, removeRestDay, isRestDay, getRestDays, addSundaysAsRestDays,

    // Счетчики использования
    incrementUsageCounter, getUsageCounters, getAverageUsageCounters, getAllUsageCounters,

    // Автотеги
    getAutoTag,

    DB_PATH
};

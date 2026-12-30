const { Composer } = require('telegraf');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');
const axios = require('axios');
const db = require('../../db');

const execFileAsync = promisify(execFile);
const bot = new Composer();

// Папка для хранения видео
const VIDEO_DIR = path.resolve(__dirname, '../../media/1se');
if (!fs.existsSync(VIDEO_DIR)) {
    fs.mkdirSync(VIDEO_DIR, { recursive: true });
}

// Единый профиль (720x1280, 30fps, H264 + AAC 44.1kHz stereo)
const TARGET_TIMESCALE = '15360';
const FONT_PATH = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';
const CONCAT_BATCH_SIZE = 25;

const MONTHS_RU_GENITIVE = [
    'января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
    'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'
];

function formatDateLabel(dateStr) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || ''));
    if (!m) return String(dateStr || '');
    const monthName = MONTHS_RU_GENITIVE[Number(m[2]) - 1];
    if (!monthName) return String(dateStr || '');
    return `${Number(m[3])} ${monthName}`;
}

async function probeStreams(filePath) {
    const { stdout } = await execFileAsync('ffprobe', [
        '-v', 'error',
        '-show_entries', 'stream=codec_type,codec_name,width,height,r_frame_rate,time_base,sample_rate,channels',
        '-of', 'json',
        filePath
    ]);
    const info = JSON.parse(stdout || '{}');
    const streams = info.streams || [];
    const video = streams.find(s => s.codec_type === 'video') || null;
    const audio = streams.find(s => s.codec_type === 'audio') || null;
    return { video, audio };
}

function isNormalizedProfile(probe) {
    const { video, audio } = probe || {};
    if (!video || !audio) return false;
    return (
        video.codec_name === 'h264' &&
        Number(video.width) === 720 &&
        Number(video.height) === 1280 &&
        video.time_base === `1/${TARGET_TIMESCALE}` &&
        audio.codec_name === 'aac' &&
        Number(audio.channels) === 2
    );
}

async function normalizeVideoFile(srcPath, dstPath, dateStr = '') {
    const probe = await probeStreams(srcPath).catch(() => ({ video: null, audio: null }));
    const args = ['-y', '-nostdin', '-v', 'error', '-fflags', '+genpts', '-i', srcPath];

    if (!probe.audio) {
        args.push('-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100');
    }

    const vfParts = [
        'scale=720:1280:force_original_aspect_ratio=decrease',
        'pad=720:1280:(ow-iw)/2:(oh-ih)/2',
        'setsar=1',
        'fps=30',
        'format=yuv420p'
    ];
    if (dateStr && fs.existsSync(FONT_PATH)) {
        const label = formatDateLabel(dateStr);
        vfParts.push(
            `drawtext=fontfile=${FONT_PATH}:text='${label}':fontsize=26:fontcolor=white@0.92:box=1:boxcolor=black@0.42:boxborderw=8:x=24:y=24`
        );
    }

    args.push(
        '-vf', vfParts.join(','),
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-video_track_timescale', TARGET_TIMESCALE,
        '-c:a', 'aac', '-b:a', '128k', '-ar', '44100', '-ac', '2'
    );

    if (probe.audio) {
        args.push('-af', 'aresample=44100:async=1:first_pts=0,apad');
    } else {
        args.push('-map', '0:v:0', '-map', '1:a:0');
    }

    args.push('-shortest', dstPath);
    await execFileAsync('ffmpeg', args);
}

async function concatWithFilterBatch(clipPaths, outPath, { faststart = false, crf = '21' } = {}) {
    if (clipPaths.length === 1) {
        fs.copyFileSync(clipPaths[0], outPath);
        return;
    }

    const args = ['-y', '-nostdin', '-v', 'error'];
    const filterInputs = [];
    clipPaths.forEach((p, idx) => {
        args.push('-i', p);
        filterInputs.push(`[${idx}:v][${idx}:a]`);
    });

    const filter = `${filterInputs.join('')}concat=n=${clipPaths.length}:v=1:a=1[v][a]`;
    args.push(
        '-filter_complex', filter,
        '-map', '[v]', '-map', '[a]',
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', crf, '-pix_fmt', 'yuv420p',
        '-video_track_timescale', TARGET_TIMESCALE,
        '-c:a', 'aac', '-b:a', '128k', '-ar', '44100', '-ac', '2'
    );
    if (faststart) {
        args.push('-movflags', '+faststart');
    }
    args.push(outPath);
    await execFileAsync('ffmpeg', args);
}

// Склейка через filter_complex concat батчами — исключает накопление рассинхрона AAC/видео на стыках
async function concatClipsInSync(clipPaths, outPath, workDir) {
    if (clipPaths.length <= CONCAT_BATCH_SIZE) {
        await concatWithFilterBatch(clipPaths, outPath, { faststart: true, crf: '22' });
        return;
    }

    const chunks = [];
    for (let i = 0; i < clipPaths.length; i += CONCAT_BATCH_SIZE) {
        const slice = clipPaths.slice(i, i + CONCAT_BATCH_SIZE);
        const chunkOut = path.join(workDir, `chunk_${String(chunks.length).padStart(3, '0')}.mp4`);
        await concatWithFilterBatch(slice, chunkOut, { faststart: false, crf: '18' });
        chunks.push(chunkOut);
    }

    await concatClipsInSync(chunks, outPath, workDir);
}

// 1. ПРИЕМ ВИДЕО
bot.on('video', async (ctx) => {
    const video = ctx.message.video;

    if (video.duration > 3) {
        return ctx.reply(`⏳ Слишком длинное видео (${video.duration} сек). Принимаю только до 3 секунд!`);
    }

    const msg = await ctx.reply('📥 Скачиваю и подготавливаю кусочек дня...');
    const dateStr = new Date().toISOString().split('T')[0];
    const stamp = Date.now();
    const rawPath = path.join(VIDEO_DIR, `${dateStr}_${stamp}_raw.mp4`);
    const filePath = path.join(VIDEO_DIR, `${dateStr}_${stamp}.mp4`);

    try {
        const fileLink = await ctx.telegram.getFileLink(video.file_id);
        const writer = fs.createWriteStream(rawPath);
        const response = await axios({
            url: fileLink.href,
            method: 'GET',
            responseType: 'stream',
            timeout: 25000
        });

        response.data.pipe(writer);
        await new Promise((resolve, reject) => {
            writer.on('finish', resolve);
            writer.on('error', reject);
        });

        await normalizeVideoFile(rawPath, filePath, dateStr);
        fs.rmSync(rawPath, { force: true });

        await db.dbRun(
            'INSERT INTO one_second_videos (user_id, file_path, date, is_automatic) VALUES (?, ?, ?, 0)',
            [ctx.from.id, filePath, dateStr]
        );

        await ctx.telegram.editMessageText(ctx.chat.id, msg.message_id, null, `✅ Сохранил! Это твой ${dateStr} (${formatDateLabel(dateStr)}).`);
    } catch (e) {
        console.error('1se save error:', e);
        fs.rmSync(rawPath, { force: true });
        fs.rmSync(filePath, { force: true });
        await ctx.telegram.editMessageText(ctx.chat.id, msg.message_id, null, 'Ошибка сохранения видео: ' + e.message).catch(() => {
            ctx.reply('Ошибка сохранения видео: ' + e.message).catch(() => {});
        });
    }
});

const activeMovieUsers = new Set();

// 2. СКЛЕЙКА ФИЛЬМА (/movie или /movie 2027)
bot.hears(/^\/movie(?:@\w+)?(?:\s+(\d{4}))?$/, async (ctx) => {
    const userId = ctx.from.id;
    const chatId = ctx.chat.id;
    if (activeMovieUsers.has(userId)) {
        return ctx.reply('⏳ Монтаж уже идёт, дождись завершения.');
    }

    const year = ctx.match[1] || String(new Date().getFullYear());
    const msg = await ctx.reply(`🎬 Начинаю монтаж за ${year} год... Это займет немного времени.`);

    activeMovieUsers.add(userId);
    (async () => {
        const outputFileName = path.join(VIDEO_DIR, `movie_${userId}_${year}_${Date.now()}.mp4`);
        const tempWorkDir = path.join(VIDEO_DIR, `work_${userId}_${Date.now()}`);

        try {
            const rows = await db.dbAll(
                'SELECT file_path, date FROM one_second_videos WHERE user_id = ? AND is_automatic = 0 AND date LIKE ? ORDER BY date ASC, id ASC',
                [userId, `${year}-%`]
            );

            const existingRows = rows.filter(r => r.file_path && fs.existsSync(r.file_path));
            if (existingRows.length < 2) {
                await ctx.telegram.editMessageText(chatId, msg.message_id, null, `⚠️ За ${year} год нужно минимум 2 видео (сейчас: ${existingRows.length}).`).catch(() => {});
                return;
            }

            fs.mkdirSync(tempWorkDir, { recursive: true });
            const clipPaths = [];
            for (let i = 0; i < existingRows.length; i++) {
                const p = existingRows[i].file_path;
                const probe = await probeStreams(p).catch(() => null);
                if (isNormalizedProfile(probe)) {
                    clipPaths.push(path.resolve(p));
                } else {
                    const normPath = path.join(tempWorkDir, `norm_${String(i).padStart(4, '0')}.mp4`);
                    await normalizeVideoFile(p, normPath, existingRows[i].date);
                    clipPaths.push(normPath);
                }
            }

            await concatClipsInSync(clipPaths, outputFileName, tempWorkDir);

            await ctx.telegram.sendVideo(chatId, { source: outputFileName }, { caption: `🎥 Твой фильм 1 Second Everyday за ${year} год!` });
            await ctx.telegram.deleteMessage(chatId, msg.message_id).catch(() => {});
        } catch (e) {
            console.error('1se movie error:', e);
            await ctx.telegram.editMessageText(chatId, msg.message_id, null, 'Ошибка монтажа: ' + e.message).catch(() => {
                ctx.telegram.sendMessage(chatId, 'Ошибка монтажа: ' + e.message).catch(() => {});
            });
        } finally {
            activeMovieUsers.delete(userId);
            fs.rmSync(outputFileName, { force: true });
            fs.rmSync(tempWorkDir, { recursive: true, force: true });
        }
    })();
});

// --- ФУНКЦИИ ДЛЯ ВЕЧЕРНЕГО НАПОМИНАНИЯ ---

async function checkVideoForToday(userId) {
    const today = new Date().toISOString().split('T')[0];
    const row = await db.dbGet(
        'SELECT id FROM one_second_videos WHERE user_id = ? AND date = ? AND is_automatic = 0',
        [userId, today]
    );
    return !!row;
}

async function sendEveningReminder(bot, userId) {
    const hasVideo = await checkVideoForToday(userId);
    if (!hasVideo) {
        try {
            await bot.telegram.sendMessage(
                userId,
                '🎬 *Вечернее напоминание!*\nНе забудь загрузить свой кусочек дня (видео до 3 секунд)!',
                { parse_mode: 'Markdown' }
            );
        } catch (e) {
            console.error(`Не удалось отправить напоминание юзеру ${userId}:`, e.message);
        }
    }
}

module.exports = bot;
module.exports.checkVideoForToday = checkVideoForToday;
module.exports.sendEveningReminder = sendEveningReminder;
module.exports.normalizeVideoFile = normalizeVideoFile;
module.exports.concatClipsInSync = concatClipsInSync;

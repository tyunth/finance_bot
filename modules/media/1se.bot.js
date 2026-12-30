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

// Папка для черного видео
const BLACK_VIDEO_PATH = path.join(VIDEO_DIR, 'black_1sec.mp4');

// Единый профиль (720x1280, 30fps, H264, timescale 15360 + AAC 44.1kHz stereo), чтобы склейка никогда не ломала таймкоды
const TARGET_TIMESCALE = '15360';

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

async function normalizeVideoFile(srcPath, dstPath) {
    const probe = await probeStreams(srcPath).catch(() => ({ video: null, audio: null }));
    const args = ['-y', '-v', 'error', '-i', srcPath];

    if (!probe.audio) {
        args.push('-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100');
    }

    args.push(
        '-vf', 'scale=720:1280:force_original_aspect_ratio=decrease,pad=720:1280:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,format=yuv420p',
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-video_track_timescale', TARGET_TIMESCALE,
        '-c:a', 'aac', '-b:a', '128k', '-ar', '44100', '-ac', '2'
    );

    if (probe.audio) {
        args.push('-af', 'aresample=44100:async=1,aformat=sample_fmts=fltp:channel_layouts=stereo');
    } else {
        args.push('-map', '0:v:0', '-map', '1:a:0', '-shortest');
    }

    args.push(dstPath);
    await execFileAsync('ffmpeg', args);
}

async function ensureBlackVideo() {
    if (fs.existsSync(BLACK_VIDEO_PATH)) {
        const probe = await probeStreams(BLACK_VIDEO_PATH).catch(() => null);
        if (isNormalizedProfile(probe)) return true;
    }

    await execFileAsync('ffmpeg', [
        '-y', '-v', 'error',
        '-f', 'lavfi', '-i', 'color=c=black:s=720x1280:r=30:d=1',
        '-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100',
        '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-video_track_timescale', TARGET_TIMESCALE,
        '-c:a', 'aac', '-b:a', '128k', '-ar', '44100', '-ac', '2',
        '-shortest', BLACK_VIDEO_PATH
    ]);
    return true;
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

        await normalizeVideoFile(rawPath, filePath);
        fs.rmSync(rawPath, { force: true });

        // Если за этот день уже успела создаться чёрная заглушка — заменяем её реальным видео
        const oldAutoRows = await db.dbAll(
            'SELECT id, file_path FROM one_second_videos WHERE user_id = ? AND date = ? AND is_automatic = 1',
            [ctx.from.id, dateStr]
        );
        for (const r of oldAutoRows) {
            if (r.file_path && fs.existsSync(r.file_path)) {
                fs.rmSync(r.file_path, { force: true });
            }
            await db.dbRun('DELETE FROM one_second_videos WHERE id = ?', [r.id]);
        }

        await db.dbRun(
            'INSERT INTO one_second_videos (user_id, file_path, date, is_automatic) VALUES (?, ?, ?, 0)',
            [ctx.from.id, filePath, dateStr]
        );

        await ctx.telegram.editMessageText(ctx.chat.id, msg.message_id, null, `✅ Сохранил! Это твой ${dateStr}.`);
    } catch (e) {
        console.error('1se save error:', e);
        fs.rmSync(rawPath, { force: true });
        fs.rmSync(filePath, { force: true });
        await ctx.telegram.editMessageText(ctx.chat.id, msg.message_id, null, 'Ошибка сохранения видео: ' + e.message).catch(() => {
            ctx.reply('Ошибка сохранения видео: ' + e.message).catch(() => {});
        });
    }
});

// 2. СКЛЕЙКА ФИЛЬМА (/movie или /movie 2026)
bot.hears(/^\/movie(?:@\w+)?(?:\s+(\d{4}))?$/, async (ctx) => {
    const year = ctx.match[1] || String(new Date().getFullYear());
    const msg = await ctx.reply(`🎬 Начинаю монтаж за ${year} год... Это займет немного времени.`);

    const listFileName = path.join(VIDEO_DIR, `list_${ctx.from.id}_${Date.now()}.txt`);
    const outputFileName = path.join(VIDEO_DIR, `movie_${ctx.from.id}_${year}_${Date.now()}.mp4`);
    const tempNormDir = path.join(VIDEO_DIR, `norm_${ctx.from.id}_${Date.now()}`);

    try {
        const rows = await db.dbAll(
            'SELECT file_path FROM one_second_videos WHERE user_id = ? AND date LIKE ? ORDER BY date ASC, id ASC',
            [ctx.from.id, `${year}-%`]
        );

        const existingRows = rows.filter(r => r.file_path && fs.existsSync(r.file_path));
        if (existingRows.length < 2) {
            await ctx.telegram.editMessageText(ctx.chat.id, msg.message_id, null, `⚠️ За ${year} год нужно минимум 2 видео (сейчас: ${existingRows.length}).`).catch(() => {});
            return;
        }

        fs.mkdirSync(tempNormDir, { recursive: true });
        const clipPaths = [];
        for (let i = 0; i < existingRows.length; i++) {
            const p = existingRows[i].file_path;
            const probe = await probeStreams(p).catch(() => null);
            if (isNormalizedProfile(probe)) {
                clipPaths.push(path.resolve(p));
            } else {
                const normPath = path.join(tempNormDir, `${String(i).padStart(4, '0')}.mp4`);
                await normalizeVideoFile(p, normPath);
                clipPaths.push(normPath);
            }
        }

        const fileContent = clipPaths.map(p => `file '${p.replace(/'/g, "'\\''")}'`).join('\n');
        fs.writeFileSync(listFileName, fileContent);

        await execFileAsync('ffmpeg', [
            '-y', '-v', 'error',
            '-f', 'concat', '-safe', '0', '-i', listFileName,
            '-c', 'copy', '-movflags', '+faststart',
            outputFileName
        ]);

        await ctx.replyWithVideo({ source: outputFileName }, { caption: `🎥 Твой фильм 1 Second Everyday за ${year} год!` });
        await ctx.telegram.deleteMessage(ctx.chat.id, msg.message_id).catch(() => {});
    } catch (e) {
        console.error('1se movie error:', e);
        await ctx.telegram.editMessageText(ctx.chat.id, msg.message_id, null, 'Ошибка монтажа: ' + e.message).catch(() => {
            ctx.reply('Ошибка монтажа: ' + e.message).catch(() => {});
        });
    } finally {
        fs.rmSync(listFileName, { force: true });
        fs.rmSync(outputFileName, { force: true });
        fs.rmSync(tempNormDir, { recursive: true, force: true });
    }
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
                '🎬 *Вечернее напоминание!*\nНе забудь загрузить свой кусочек дня!\nВидео должно быть не дольше 3 секунд.\nЕсли не успеешь — вместо него загрузится черное видео.',
                { parse_mode: 'Markdown' }
            );
        } catch (e) {
            console.error(`Не удалось отправить напоминание юзеру ${userId}:`, e.message);
        }
    }
}

async function uploadBlackVideo(userId) {
    const today = new Date().toISOString().split('T')[0];

    const existingRow = await db.dbGet(
        'SELECT id FROM one_second_videos WHERE user_id = ? AND date = ?',
        [userId, today]
    );
    if (existingRow) {
        console.log(`Видео за ${today} уже существует для пользователя ${userId}`);
        return false;
    }

    try {
        await ensureBlackVideo();
        const fileName = `${today}_${Date.now()}_black.mp4`;
        const filePath = path.join(VIDEO_DIR, fileName);
        fs.copyFileSync(BLACK_VIDEO_PATH, filePath);

        await db.dbRun(
            'INSERT INTO one_second_videos (user_id, file_path, date, is_automatic) VALUES (?, ?, ?, 1)',
            [userId, filePath, today]
        );

        console.log(`Черное видео загружено для пользователя ${userId} за ${today}`);
        return true;
    } catch (e) {
        console.error('Ошибка загрузки черного видео:', e);
        return false;
    }
}

module.exports = bot;
module.exports.checkVideoForToday = checkVideoForToday;
module.exports.sendEveningReminder = sendEveningReminder;
module.exports.uploadBlackVideo = uploadBlackVideo;

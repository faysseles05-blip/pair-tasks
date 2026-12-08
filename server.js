const express = require('express');
const path = require('path');
const cron = require('node-cron');
const TelegramBot = require('node-telegram-bot-api');
const { createClient } = require('@supabase/supabase-js');

const BOT_TOKEN = process.env.BOT_TOKEN;
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_KEY;
const WEB_APP_URL = process.env.WEB_APP_URL;

const USER_1_ID = Number(process.env.USER_1_ID);
const USER_2_ID = Number(process.env.USER_2_ID);
const USER_1_NAME = process.env.USER_1_NAME || 'Шамс';
const USER_2_NAME = process.env.USER_2_NAME || 'Жинка';

const ALLOWED_USERS = [USER_1_ID, USER_2_ID];

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);
const bot = new TelegramBot(BOT_TOKEN, { polling: true });

app.get('/api/config', (req, res) => {
  res.json({
    supabaseUrl: SUPABASE_URL,
    supabaseKey: SUPABASE_KEY,
    user1: { id: USER_1_ID, name: USER_1_NAME },
    user2: { id: USER_2_ID, name: USER_2_NAME }
  });
});

app.post('/api/ping', async (req, res) => {
  const { senderId, taskTitle } = req.body;
  if (!ALLOWED_USERS.includes(Number(senderId))) return res.status(403).end();

  const isUser1 = Number(senderId) === USER_1_ID;
  const targetId = isUser1 ? USER_2_ID : USER_1_ID;
  const senderName = isUser1 ? USER_1_NAME : USER_2_NAME;

  try {
    await bot.sendMessage(
      targetId,
      `⚡️ <b>${senderName}</b> напоминает:\n«${taskTitle}»`,
      { parse_mode: 'HTML' }
    );
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

bot.onText(/\/start/, (msg) => {
  const chatId = msg.chat.id;
  if (!ALLOWED_USERS.includes(chatId)) {
    return bot.sendMessage(chatId, `⛔️ Доступ закрыт. Твой ID: ${chatId}`);
  }

  bot.sendMessage(chatId, 'Открывай наш общий список дел и напоминаний 👇', {
    reply_markup: {
      inline_keyboard: [[
        { text: '📋 Открыть список', web_app: { url: WEB_APP_URL } }
      ]]
    }
  });
});

cron.schedule('* * * * *', async () => {
  const now = new Date().toISOString();
  const { data: dueTasks, error } = await supabase
    .from('tasks')
    .select('*')
    .eq('completed', false)
    .eq('reminded', false)
    .lte('remind_at', now);

  if (error || !dueTasks || dueTasks.length === 0) return;

  for (const task of dueTasks) {
    const text = `⏰ <b>Напоминание:</b>\n${task.title}`;
    const targets =
      task.assignee === 'user1' ? [USER_1_ID] :
      task.assignee === 'user2' ? [USER_2_ID] :
      [USER_1_ID, USER_2_ID];

    for (const uid of targets) {
      bot.sendMessage(uid, text, { parse_mode: 'HTML' }).catch(() => {});
    }

    if (task.repeat_type === 'daily' || task.repeat_type === 'weekly') {
      const nextDate = new Date(task.remind_at);
      nextDate.setDate(nextDate.getDate() + (task.repeat_type === 'daily' ? 1 : 7));
      await supabase.from('tasks').update({ remind_at: nextDate.toISOString() }).eq('id', task.id);
    } else {
      await supabase.from('tasks').update({ reminded: true }).eq('id', task.id);
    }
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
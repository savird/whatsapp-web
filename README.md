# 📱 WhatsApp Chat Viewer & Logger

A Node.js + Express app that uses [whatsapp-web.js](https://github.com/pedroslopez/whatsapp-web.js) to connect to WhatsApp Web, fetch your chats and messages, and log them locally as JSON files.

---

## 🚀 Features

- 🔐 Local authentication (QR code login)
- 💬 Fetch and display all chats
- 📜 View recent messages from any chat
- 📨 Send messages via API
- 🧠 Logs recent messages from up to 10 chats
- 🗂 Messages stored as JSON files in `chat_logs/`

---

## 🛠 Setup

```bash
1. Clone the Repo

git clone https://github.com/your-username/whatsapp-web.git
cd whatsapp-web

2. Install Dependencies

npm install
3. Start the App

node index.js
4. Scan the QR Code
Open your browser and go to http://0.0.0.0:3000/qr
Scan the QR code with your WhatsApp mobile app.
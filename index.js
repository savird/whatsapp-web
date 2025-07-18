const { Client, LocalAuth } = require('whatsapp-web.js');
const express = require('express');
const qrcode = require('qrcode');
const fs = require('fs');
const path = require('path');
const bodyParser = require('body-parser');

const app = express();
const PORT = 3000;

const LOG_DIR = path.join(__dirname, 'chat_logs');
if (!fs.existsSync(LOG_DIR)) fs.mkdirSync(LOG_DIR);

let qrCodeData = null;
let clientReady = false;

app.use(express.static('public'));
app.use(bodyParser.json());

// WhatsApp Client Setup
const client = new Client({
    authStrategy: new LocalAuth(),
    puppeteer: {
        headless: true,
        args: [
            '--no-sandbox', 
            '--disable-setuid-sandbox',
            '--disable-dev-shm-usage',
            '--disable-accelerated-2d-canvas',
            '--no-first-run',
            '--no-zygote',
            '--single-process',
            '--disable-gpu'
        ]
    }
});

// Serve QR code or connection status
app.get('/qr', async (req, res) => {
    if (clientReady) {
        // Client is connected, no QR needed
        return res.status(204).send();
    }
    if (!qrCodeData) {
        return res.status(202).json({ message: 'QR code not ready yet' });
    }
    
    // Return QR code as image
    res.setHeader('Content-Type', 'text/html');
    res.send(`<img src="${qrCodeData}" style="width:300px;height:300px;display:block;margin:0 auto;" alt="WhatsApp QR Code" />`);
});

// Connection status endpoint
app.get('/api/status', (req, res) => {
    res.json({
        ready: clientReady,
        hasQR: !!qrCodeData
    });
});

// Get all chats
app.get('/api/chats', async (req, res) => {
    if (!clientReady) {
        return res.status(503).json({ error: 'Client not ready' });
    }

    try {
        const chats = await client.getChats();
        const filteredChats = chats
            .filter(chat => chat.id.user !== 'status' && chat.name !== 'WhatsApp')
            .sort((a, b) => b.timestamp - a.timestamp); // Sort by most recent

        res.json(filteredChats.map(chat => ({
            id: chat.id._serialized,
            name: chat.name || chat.id.user,
            isGroup: chat.isGroup,
            timestamp: chat.timestamp,
            unreadCount: chat.unreadCount || 0
        })));
    } catch (error) {
        console.error('Error fetching chats:', error);
        res.status(500).json({ error: 'Failed to fetch chats' });
    }
});

// Get messages for a chat
app.get('/api/messages/:chatId', async (req, res) => {
    if (!clientReady) {
        return res.status(503).json({ error: 'Client not ready' });
    }

    try {
        const chat = await client.getChatById(req.params.chatId);
        const messages = await chat.fetchMessages({ limit: 50 });

        const formattedMessages = messages.reverse().map(msg => ({
            id: msg.id._serialized,
            from: msg.fromMe ? 'You' : msg._data.notifyName || msg.author || msg.from || 'Unknown',
            body: msg.body || (msg.hasMedia ? '[Media]' : '[Empty Message]'),
            timestamp: new Date(msg.timestamp * 1000),
            isMedia: msg.hasMedia,
            type: msg.type,
            fromMe: msg.fromMe
        }));

        res.json(formattedMessages);
    } catch (error) {
        console.error('Error fetching messages:', error);
        res.status(500).json({ error: 'Failed to fetch messages' });
    }
});

// Send a message to a chat
app.post('/api/send', async (req, res) => {
    if (!clientReady) {
        return res.status(503).json({ error: 'Client not ready' });
    }

    try {
        const { chatId, message } = req.body;
        
        if (!chatId || !message || !message.trim()) {
            return res.status(400).json({ error: 'Chat ID and message are required' });
        }

        const chat = await client.getChatById(chatId);
        const sentMsg = await chat.sendMessage(message.trim());

        res.json({
            success: true,
            messageId: sentMsg.id._serialized,
            timestamp: new Date()
        });
    } catch (error) {
        console.error('Error sending message:', error);
        res.status(500).json({ error: 'Failed to send message' });
    }
});

// WhatsApp Event Handlers
client.on('qr', async qr => {
    console.log('🔳 QR code generated');
    try {
        qrCodeData = await qrcode.toDataURL(qr);
        console.log('📱 QR code ready for scanning');
    } catch (error) {
        console.error('Error generating QR code:', error);
    }
});

client.on('ready', async () => {
    console.log('✅ WhatsApp client is ready!');
    clientReady = true;
    qrCodeData = null; // Clear QR code data when connected

    try {
        const chats = await client.getChats();
        const validChats = chats.filter(chat => 
            chat.id.user !== 'status' && chat.name !== 'WhatsApp'
        );
        
        console.log(`💬 Found ${validChats.length} chats`);

        // Store initial chat logs
        for (const chat of validChats.slice(0, 10)) { // Limit to first 10 chats
            try {
                const safeName = (chat.name || chat.id.user || 'unknown')
                    .replace(/[^\w\s-]/gi, '_')
                    .substring(0, 50); // Limit filename length
                
                const filePath = path.join(LOG_DIR, `${safeName}.json`);

                const messages = await chat.fetchMessages({ limit: 20 });
                const formatted = messages.map(msg => ({
                    from: msg.fromMe ? 'You' : msg._data.notifyName || msg.author || msg.from || 'Unknown',
                    message: msg.body || (msg.hasMedia ? '[Media]' : '[Empty Message]'),
                    timestamp: new Date(msg.timestamp * 1000).toISOString(),
                    type: msg.type
                }));

                fs.writeFileSync(filePath, JSON.stringify(formatted, null, 2));
                console.log(`📁 Stored ${formatted.length} messages for ${safeName}`);
            } catch (chatError) {
                console.error(`Error processing chat ${chat.name}:`, chatError);
            }
        }
    } catch (error) {
        console.error('Error processing chats on ready:', error);
    }
});

client.on('message', async message => {
    try {
        const chat = await message.getChat();
        
        // Skip messages from the official WhatsApp chat
        if (chat.id.user === 'status' || chat.name === 'WhatsApp') {
            return;
        }

        const contact = await message.getContact();
        const chatName = chat.name || contact.number || chat.id.user;
        const safeName = chatName.replace(/[^\w\s-]/gi, '_').substring(0, 50);
        const filePath = path.join(LOG_DIR, `${safeName}.json`);

        const logEntry = {
            from: message.fromMe ? 'You' : contact.pushname || contact.number || 'Unknown',
            message: message.body || (message.hasMedia ? '[Media]' : '[Empty Message]'),
            timestamp: new Date().toISOString(),
            type: message.type
        };

        let history = [];
        if (fs.existsSync(filePath)) {
            try {
                const fileContent = fs.readFileSync(filePath, 'utf8');
                history = JSON.parse(fileContent);
            } catch (parseError) {
                console.error(`Error parsing chat log for ${safeName}:`, parseError);
                history = [];
            }
        }
        
        history.push(logEntry);
        
        // Keep only last 100 messages to prevent file from growing too large
        if (history.length > 100) {
            history = history.slice(-100);
        }
        
        fs.writeFileSync(filePath, JSON.stringify(history, null, 2));
    } catch (error) {
        console.error('Error handling message:', error);
    }
});

client.on('auth_failure', msg => {
    console.error('❌ AUTHENTICATION FAILURE:', msg);
    clientReady = false;
    qrCodeData = null;
});

client.on('disconnected', reason => {
    console.log('🔌 Client disconnected:', reason);
    clientReady = false;
    qrCodeData = null;
});

client.on('loading_screen', (percent, message) => {
    console.log('Loading screen:', percent, message);
});

client.on('authenticated', () => {
    console.log('🔐 Client authenticated');
});

// Error handling for the client
client.on('error', error => {
    console.error('Client error:', error);
});

// Graceful shutdown
process.on('SIGINT', async () => {
    console.log('🛑 Shutting down gracefully...');
    try {
        await client.destroy();
    } catch (error) {
        console.error('Error during shutdown:', error);
    }
    process.exit(0);
});

// Initialize client
console.log('🚀 Initializing WhatsApp client...');
client.initialize();

app.listen(PORT, () => {
    console.log(`🌐 Server running on http://localhost:${PORT}`);
    console.log('📱 Open your browser and scan the QR code to connect WhatsApp');
});
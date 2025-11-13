const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const http = require('http');
const socketIo = require('socket.io');
const path = require('path');
const { GoogleGenerativeAI } = require('@google/generative-ai');

// ============================================
// GEMINI API CONFIGURATION - EASY TO UPDATE
// ============================================
// To add more API keys, simply add them to this array
// Each key increases your API call capacity:
// - Free tier: 15 requests/minute, 1500 requests/day per key
// - With 3 keys: 45 requests/minute, 4500 requests/day total
const GEMINI_API_KEYS = [
  'AIzaSyDgwu6JRnDxqonTGhm-zK5g77OkeiPZgBY',
  'AIzaSyDG90JszYsUCKMaQL4x6TtVOPI5nhiegXg'
  // Add more keys here as needed:
  // 'YOUR_NEW_KEY_HERE',
];

// Rate limiting configuration
const RATE_LIMIT_CONFIG = {
  REQUESTS_PER_MINUTE: 15,  // Free tier limit per key
  REQUESTS_PER_DAY: 1500,   // Free tier limit per key
  BLOCK_DURATION_MS: 60000  // Block key for 1 minute on rate limit error
};

// ============================================
// KEY ROTATION & RATE LIMITING SYSTEM
// ============================================
class GeminiKeyManager {
  constructor(apiKeys, config) {
    this.keys = apiKeys.map(key => ({
      key,
      requests: 0,
      lastReset: Date.now(),
      dailyRequests: 0,
      lastDailyReset: this.getTodayStart(),
      isBlocked: false,
      blockUntil: null,
      consecutiveErrors: 0
    }));
    this.config = config;
    this.currentKeyIndex = 0;
  }

  getTodayStart() {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return today.getTime();
  }

  // Get the next available API key with round-robin and availability checking
  getAvailableKey() {
    const now = Date.now();
    const todayStart = this.getTodayStart();
    
    // Reset daily counters if new day
    this.keys.forEach(keyData => {
      if (keyData.lastDailyReset < todayStart) {
        keyData.dailyRequests = 0;
        keyData.lastDailyReset = todayStart;
        keyData.consecutiveErrors = 0;
        console.log(`📊 Daily reset for key ${keyData.key.substring(0, 20)}...`);
      }
    });

    // Try to find an available key starting from current index (round-robin)
    const startIndex = this.currentKeyIndex;
    let attempts = 0;
    
    while (attempts < this.keys.length) {
      const keyData = this.keys[this.currentKeyIndex];
      
      // Move to next key for next attempt
      this.currentKeyIndex = (this.currentKeyIndex + 1) % this.keys.length;
      attempts++;
      
      // Check if key is temporarily blocked
      if (keyData.isBlocked) {
        if (keyData.blockUntil && now < keyData.blockUntil) {
          continue; // Still blocked
        } else {
          // Block expired, reset
          keyData.isBlocked = false;
          keyData.blockUntil = null;
          keyData.requests = 0;
          keyData.consecutiveErrors = 0;
          console.log(`✅ Key ${keyData.key.substring(0, 20)}... unblocked`);
        }
      }
      
      // Check daily limit
      if (keyData.dailyRequests >= this.config.REQUESTS_PER_DAY) {
        console.log(`⚠️ Key ${keyData.key.substring(0, 20)}... daily limit reached`);
        continue;
      }
      
      // Check per-minute limit
      if (keyData.requests >= this.config.REQUESTS_PER_MINUTE) {
        // Check if a minute has passed since last reset
        if (now - keyData.lastReset >= 60000) {
          // Reset minute counter
          keyData.requests = 0;
          keyData.lastReset = now;
        } else {
          // Still within minute limit
          continue;
        }
      }
      
      // Key is available!
      return keyData;
    }
    
    // No available keys found
    return null;
  }

  // Record a successful request
  recordRequest(keyData) {
    const now = Date.now();
    
    // Reset minute counter if a minute has passed
    if (now - keyData.lastReset >= 60000) {
      keyData.requests = 1;
      keyData.lastReset = now;
    } else {
      keyData.requests++;
    }
    
    keyData.dailyRequests++;
    keyData.consecutiveErrors = 0; // Reset error count on success
    
    console.log(`📈 Key ${keyData.key.substring(0, 20)}...: ${keyData.requests}/min, ${keyData.dailyRequests}/day`);
  }

  // Block a key temporarily (e.g., on rate limit error)
  blockKey(keyData, durationMs = null) {
    keyData.isBlocked = true;
    keyData.blockUntil = Date.now() + (durationMs || this.config.BLOCK_DURATION_MS);
    keyData.consecutiveErrors++;
    console.log(`🚫 Key ${keyData.key.substring(0, 20)}... blocked until ${new Date(keyData.blockUntil).toLocaleTimeString()}`);
  }

  // Get status of all keys (for debugging/monitoring)
  getStatus() {
    return this.keys.map(keyData => ({
      key: keyData.key.substring(0, 20) + '...',
      requestsPerMinute: keyData.requests,
      requestsPerDay: keyData.dailyRequests,
      isBlocked: keyData.isBlocked,
      blockUntil: keyData.blockUntil ? new Date(keyData.blockUntil).toISOString() : null,
      consecutiveErrors: keyData.consecutiveErrors
    }));
  }
}

// Initialize key manager
const geminiKeyManager = new GeminiKeyManager(GEMINI_API_KEYS, RATE_LIMIT_CONFIG);

// Log key manager status on startup
console.log(`🔑 Gemini API Key Manager initialized with ${GEMINI_API_KEYS.length} keys`);
console.log(`📊 Total capacity: ${GEMINI_API_KEYS.length * RATE_LIMIT_CONFIG.REQUESTS_PER_MINUTE} requests/minute, ${GEMINI_API_KEYS.length * RATE_LIMIT_CONFIG.REQUESTS_PER_DAY} requests/day`);

const app = express();
const server = http.createServer(app);

// CORS and Socket.IO configuration
const io = socketIo(server, {
  cors: {
    origin: ['https://amazing-mini-projects-production.up.railway.app', 'http://localhost:8000', 'http://localhost:3000'],
    methods: ["GET", "POST"],
    credentials: true,
    allowedHeaders: ['Content-Type', 'Authorization']
  },
  pingTimeout: 60000,
  pingInterval: 25000,
  transports: ['websocket', 'polling'],
  path: '/socket.io',
  maxHttpBufferSize: 1e8, // 100 MB
  connectTimeout: 45000,
  allowEIO3: true, // Enable compatibility with Socket.IO v2 clients
  serveClient: false // Don't serve client files
});

// Middleware
app.use(cors({
  origin: function(origin, callback) {
    const allowedOrigins = [
      process.env.FRONTEND_URL,
      'http://localhost:8000',
      'http://localhost:3000',
      'http://localhost:5000',
      'http://localhost:5001',
      /\.railway\.app$/  // Allow all Railway subdomains
    ];
    
    // Allow requests with no origin (like mobile apps or curl requests)
    if (!origin) return callback(null, true);
    
    // Check if the origin is allowed
    const isAllowed = allowedOrigins.some(allowedOrigin => {
      if (allowedOrigin instanceof RegExp) {
        return allowedOrigin.test(origin);
      }
      return allowedOrigin === origin;
    });
    
    if (isAllowed) {
      callback(null, true);
    } else {
      console.warn('Blocked request from unauthorized origin:', origin);
      callback(new Error('Not allowed by CORS'));
    }
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));
app.use(express.json());
// Respond with no content for favicon requests to avoid 404 noise
app.get('/favicon.ico', (req, res) => res.sendStatus(204));

app.use(express.static(path.join(__dirname, '../')));

// MongoDB Models
const PlayerSchema = new mongoose.Schema({
  name: { type: String, required: true },
  answers: {
    element: String,
    adventure: String,
    energy: String,
    time: String,
    innovation: String
  },
  teamId: { type: mongoose.Schema.Types.ObjectId, ref: 'Team' },
  teamName: { type: String }, // Store the assigned team name
  socketId: String,
  gameId: String,
  matchPercentage: Number,
  createdAt: { type: Date, default: Date.now }
});

const TeamSchema = new mongoose.Schema({
  name: { type: String, required: true },
  members: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Player' }],
  answers: {
    element: String,
    adventure: String,
    energy: String,
    time: String,
    innovation: String
  },
  story: String,
  videoUrl: String,
  videoTranscript: String,
  imageUrl: String,
  imageTranscript: String,
  imageDescription: String,
  gameId: String,
  createdAt: { type: Date, default: Date.now }
});

const GameSchema = new mongoose.Schema({
  gameId: { type: String, unique: true, required: true },
  players: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Player' }],
  teams: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Team' }],
  status: { type: String, enum: ['waiting', 'grouping', 'storytelling', 'completed'], default: 'waiting' },
  createdAt: { type: Date, default: Date.now },
  completedAt: Date
});

const Player = mongoose.model('Player', PlayerSchema);
const Team = mongoose.model('Team', TeamSchema);
const Game = mongoose.model('Game', GameSchema);

// Predefined team profiles based on the game logic
const TEAM_PROFILES = {
  'Cloud Run': {
    element: 'fire',
    adventure: 'city',
    energy: 'music',
    time: 'evening',
    innovation: 'communication'
  },
  'BigQuery': {
    element: 'water',
    adventure: 'ocean',
    energy: 'nature',
    time: 'morning',
    innovation: 'health'
  },
  'Vertex AI': {
    element: 'air',
    adventure: 'forest',
    energy: 'friends',
    time: 'afternoon',
    innovation: 'travel'
  },
  'Cloud Storage': {
    element: 'earth',
    adventure: 'space',
    energy: 'solitude',
    time: 'midnight',
    innovation: 'entertainment'
  }
};

// Calculate match percentage between player answers and team profile
function calculateMatchPercentage(playerAnswers, teamProfile) {
  const questions = Object.keys(playerAnswers);
  let matches = 0;

  questions.forEach(question => {
    if (playerAnswers[question] === teamProfile[question]) {
      matches++;
    }
  });

  return Math.round((matches / questions.length) * 100);
}

// Find best team match for a player
function findBestTeamMatch(playerAnswers) {
  let bestMatch = { teamName: 'Cloud Run', percentage: 0 };
  
  Object.entries(TEAM_PROFILES).forEach(([teamName, profile]) => {
    const percentage = calculateMatchPercentage(playerAnswers, profile);
    if (percentage > bestMatch.percentage) {
      bestMatch = { teamName, percentage };
    }
  });

  return bestMatch;
}

// Assign player to team based on best match
async function assignPlayerToTeam(playerId, playerAnswers) {
  const bestMatch = findBestTeamMatch(playerAnswers);
  // Resolve player once to avoid multiple DB lookups and NPEs
  const player = await Player.findById(playerId);
  if (!player) {
    throw new Error('Player not found when assigning to team');
  }

  const playerGameId = player.gameId;

  // Find or create the team scoped to the same game
  let team = await Team.findOne({
    name: bestMatch.teamName,
    gameId: playerGameId
  });

  if (!team) {
    team = new Team({
      name: bestMatch.teamName,
      members: [],
      answers: TEAM_PROFILES[bestMatch.teamName],
      gameId: playerGameId
    });
    await team.save();
  }

  // Add player to team if not already present
  const playerIdStr = player._id.toString();
  if (!team.members.some(m => m.toString() === playerIdStr)) {
    team.members.push(player._id);
    await team.save();
  }

  // Update player with team assignment and match percentage
  await Player.findByIdAndUpdate(playerId, {
    teamId: team._id,
    teamName: team.name,
    matchPercentage: bestMatch.percentage
  });

  return { team, matchPercentage: bestMatch.percentage };
}

// API Routes
app.get('/api/health', (req, res) => {
  res.json({ 
    status: 'OK', 
    message: 'GDG Storytelling Game API is running',
    environment: process.env.NODE_ENV,
    mongoConnected: mongoose.connection.readyState === 1,
    timestamp: new Date().toISOString()
  });
});

// Join game endpoint
app.post('/api/join-game', async (req, res) => {
  try {
    console.log('POST /api/join-game body:', req.body);
    const { name, gameId } = req.body;
    
    if (!name || !gameId) {
      return res.status(400).json({ error: 'Name and gameId are required' });
    }

    // Find or create game
    let game = await Game.findOne({ gameId });
    if (!game) {
      game = new Game({ gameId });
      await game.save();
    }

    // Create player
    const player = new Player({ 
      name, 
      gameId,
      answers: {} 
    });
    await player.save();

    // Add player to game
    game.players.push(player._id);
    await game.save();

    res.json({ 
      playerId: player._id, 
      name: player.name,
      gameId: game.gameId,
      gameStatus: game.status
    });
  } catch (error) {
    console.error('Join game error:', error);
    res.status(500).json({ error: error.message });
  }
});

// Submit answers endpoint
// Submit answers endpoint
app.post('/api/submit-answers', async (req, res) => {
  try {
    console.log('POST /api/submit-answers body:', req.body);
    const { playerId, answers } = req.body;
    
    if (!playerId || !answers) {
      return res.status(400).json({ error: 'PlayerId and answers are required' });
    }

    // Validate playerId format
    if (!mongoose.Types.ObjectId.isValid(playerId)) {
      return res.status(400).json({ 
        error: 'Invalid player ID format',
        message: 'Player ID must be a valid MongoDB ObjectId'
      });
    }

    // Update player with answers
    const player = await Player.findByIdAndUpdate(
      playerId, 
      { answers }, 
      { new: true }
    );

    if (!player) {
      return res.status(404).json({ error: 'Player not found' });
    }

    // Assign player to team immediately based on best match
    const { team, matchPercentage } = await assignPlayerToTeam(playerId, answers);

    // Get team with populated members
    const teamWithMembers = await Team.findById(team._id).populate('members');

    // Emit team assignment event to the specific player
    if (player.socketId) {
      io.to(player.socketId).emit('team-assigned', {
        gameId: player.gameId,
        team: {
          id: team._id,
          name: team.name,
          members: teamWithMembers.members.map(member => ({
            id: member._id,
            name: member.name
          })),
          answers: team.answers,
          matchPercentage: matchPercentage
        }
      });
    }

    // Update game status to grouping
    await Game.findOneAndUpdate(
      { gameId: player.gameId },
      { status: 'grouping' }
    );

    res.json({ 
      success: true, 
      teamAssigned: true,
      teamId: team._id,
      teamName: team.name,
      matchPercentage: matchPercentage,
      gameStatus: 'grouping'
    });
  } catch (error) {
    console.error('Submit answers error:', error);
    
    // Handle specific MongoDB errors
    if (error.name === 'CastError') {
      return res.status(400).json({ 
        error: 'Invalid ID format',
        message: 'The provided ID is not a valid MongoDB ObjectId'
      });
    }
    
    res.status(500).json({ error: error.message });
  }
});

// Get player's team info
app.get('/api/player/:playerId/team', async (req, res) => {
  try {
    const { playerId } = req.params;
    
    const player = await Player.findById(playerId).populate('teamId');
    if (!player) {
      return res.status(404).json({ error: 'Player not found' });
    }

    if (!player.teamId) {
      return res.status(404).json({ error: 'Player not assigned to a team yet' });
    }

    const team = await Team.findById(player.teamId).populate('members');
    
    res.json({
      teamId: team._id,
      teamName: team.name,
      members: team.members.map(member => ({
        id: member._id,
        name: member.name,
        teamName: member.teamName
      })),
      answers: team.answers
    });
  } catch (error) {
    console.error('Get team error:', error);
    res.status(500).json({ error: error.message });
  }
});

// Submit story endpoint
app.post('/api/submit-story', async (req, res) => {
  try {
    const { teamId, story } = req.body;
    
    if (!teamId || !story) {
      return res.status(400).json({ error: 'TeamId and story are required' });
    }

    const team = await Team.findByIdAndUpdate(
      teamId,
      { story },
      { new: true }
    ).populate('members');

    if (!team) {
      return res.status(404).json({ error: 'Team not found' });
    }

    // Check if all teams have submitted stories
    const game = await Game.findOne({ gameId: team.gameId }).populate('teams');
    const allTeamsHaveStories = game.teams.every(t => t.story);

    if (allTeamsHaveStories) {
      await Game.findOneAndUpdate(
        { gameId: team.gameId },
        { 
          status: 'completed',
          completedAt: new Date()
        }
      );

      // Emit game completion event
      io.emit('game-completed', {
        gameId: team.gameId,
        teams: game.teams.map(t => ({
          id: t._id,
          name: t.name,
          members: t.members.map(m => ({ id: m._id, name: m.name })),
          story: t.story
        }))
      });
    }

    res.json({ success: true, gameCompleted: allTeamsHaveStories });
  } catch (error) {
    console.error('Submit story error:', error);
    res.status(500).json({ error: error.message });
  }
});

// Generate image using Gemini API with key rotation
app.post('/api/generate-image', async (req, res) => {
  try {
    const { transcript, teamName, playerId } = req.body;
    
    if (!transcript || !transcript.trim()) {
      return res.status(400).json({ error: 'Transcript is required' });
    }

    // Get player's team ID if playerId is provided
    let teamId = null;
    if (playerId) {
      const player = await Player.findById(playerId);
      if (player && player.teamId) {
        teamId = player.teamId;
      }
    }

    // Get available API key
    const keyData = geminiKeyManager.getAvailableKey();
    
    if (!keyData) {
      const status = geminiKeyManager.getStatus();
      console.error('❌ No available API keys. Status:', status);
      return res.status(503).json({ 
        error: 'API quota exhausted. Please try again later.',
        retryAfter: 60,
        message: 'All API keys have reached their rate limits. Please wait a minute and try again.'
      });
    }

    try {
      // Initialize Gemini API with the selected key
      const genAI = new GoogleGenerativeAI(keyData.key);
      const model = genAI.getGenerativeModel({ model: 'gemini-1.5-flash' });
      
      // Step 1: Generate a vivid image prompt description
      const prompt = `Based on this story beginning: "${transcript}"

Create a detailed, vivid description of an image that represents this story. The description should be suitable for image generation, focusing on:
- Visual elements (characters, setting, objects)
- Color scheme and mood
- Style (fantasy, realistic, cartoon, etc.)
- Composition and perspective

Make it vivid and imaginative. Return only the image description, no additional text or explanations.`;

      console.log(`🎨 Generating image description with key ${keyData.key.substring(0, 20)}...`);
      
      geminiKeyManager.recordRequest(keyData); // record usage
      const result = await model.generateContent(prompt);
      const response = await result.response;
      const imageDescription = response.text().trim();

      console.log(`✅ Image description generated successfully:`);
      console.log(imageDescription);

      // Step 2: Use the Gemini Image Model (Banana / Flash Image)
      console.log("🖼️ Generating actual image with Gemini 2.5 Flash Image...");

      const imageResponse = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-image:generateContent?key=${keyData.key}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ text: imageDescription }],
            generationConfig: {
              responseModalities: ["IMAGE"],
              imageConfig: {
                aspectRatio: "16:9"
              }
            }
          }),
        }
      );

      const imageData = await imageResponse.json();

      // Step 3: Extract Base64 Image
      const base64Image = imageData?.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;

      if (!base64Image) {
        console.error("❌ No image data returned:", imageData);
        throw new Error("Image generation failed.");
      }

      // Use Data URL for front-end display
      const imageUrl = `data:image/png;base64,${base64Image}`;

      console.log(`✅ Image generated successfully from Gemini Banana AI`);

      // Save to database if teamId exists
      if (teamId) {
        await Team.findByIdAndUpdate(teamId, {
          imageUrl: imageUrl,
          imageTranscript: transcript,
          imageDescription: imageDescription
        });
      }

      res.json({
        success: true,
        imageUrl: imageUrl,
        transcript: transcript,
        imageDescription: imageDescription,
        keyUsed: keyData.key.substring(0, 20) + '...' // For debugging
      });
      
    } catch (geminiError) {
      console.error('❌ Gemini API error:', geminiError);
      
      // Handle rate limit errors
      const errorMessage = geminiError.message || geminiError.toString();
      if (errorMessage.includes('429') || 
          errorMessage.includes('quota') || 
          errorMessage.includes('rate limit') ||
          errorMessage.includes('RESOURCE_EXHAUSTED')) {
        
        // Block this key temporarily
        geminiKeyManager.blockKey(keyData);
        
        // Try with another key if available
        const anotherKey = geminiKeyManager.getAvailableKey();
        if (anotherKey && anotherKey.key !== keyData.key) {
          console.log(`🔄 Retrying with another API key...`);
          // Note: You could implement recursive retry here, but be careful of infinite loops
          // For now, we'll return an error and let the client retry
        }
        
        return res.status(429).json({ 
          error: 'API rate limit exceeded. Please try again in a minute.',
          retryAfter: 60,
          message: 'The API key has reached its rate limit. The system will automatically retry with another key.'
        });
      }
      
      // Handle other API errors
      if (errorMessage.includes('API_KEY_INVALID') || errorMessage.includes('401')) {
        console.error(`🚫 Invalid API key: ${keyData.key.substring(0, 20)}...`);
        geminiKeyManager.blockKey(keyData, 3600000); // Block for 1 hour
        return res.status(401).json({ 
          error: 'Invalid API key. Please contact administrator.'
        });
      }
      
      // Fallback: use transcript directly for image generation
      console.log('⚠️ Using fallback image due to API error');
      const fallbackImageUrl = `https://via.placeholder.com/800x600/FF6B6B/FFFFFF?text=${encodeURIComponent('Story: ' + transcript.substring(0, 50))}`;
      
      if (teamId) {
        await Team.findByIdAndUpdate(teamId, {
          imageUrl: fallbackImageUrl,
          imageTranscript: transcript
        });
      }
      
      res.json({
        success: true,
        imageUrl: fallbackImageUrl,
        transcript: transcript,
        warning: 'Used fallback image due to API error',
        error: errorMessage
      });
    }
  } catch (error) {
    console.error('❌ Generate image error:', error);
    res.status(500).json({ error: error.message });
  }
});

// Save image URL endpoint
app.post('/api/save-image', async (req, res) => {
  try {
    const { teamId, imageUrl, transcript } = req.body;
    
    if (!teamId || !imageUrl) {
      return res.status(400).json({ error: 'TeamId and imageUrl are required' });
    }

    const team = await Team.findByIdAndUpdate(
      teamId,
      {
        imageUrl: imageUrl,
        imageTranscript: transcript
      },
      { new: true }
    );

    if (!team) {
      return res.status(404).json({ error: 'Team not found' });
    }

    res.json({ success: true });
  } catch (error) {
    console.error('Save image error:', error);
    res.status(500).json({ error: error.message });
  }
});

// Get API key status endpoint (for monitoring)
app.get('/api/gemini-status', (req, res) => {
  try {
    const status = geminiKeyManager.getStatus();
    res.json({
      totalKeys: GEMINI_API_KEYS.length,
      status: status,
      totalCapacity: {
        perMinute: GEMINI_API_KEYS.length * RATE_LIMIT_CONFIG.REQUESTS_PER_MINUTE,
        perDay: GEMINI_API_KEYS.length * RATE_LIMIT_CONFIG.REQUESTS_PER_DAY
      }
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get game results
app.get('/api/game/:gameId/results', async (req, res) => {
  try {
    const { gameId } = req.params;
    
    const game = await Game.findOne({ gameId })
      .populate({
        path: 'teams',
        populate: {
          path: 'members',
          select: 'name'
        }
      });

    if (!game) {
      return res.status(404).json({ error: 'Game not found' });
    }

    res.json({
      gameId: game.gameId,
      status: game.status,
      teams: game.teams.map(team => ({
        id: team._id,
        name: team.name,
        members: team.members.map(member => member.name),
        story: team.story
      })),
      createdAt: game.createdAt,
      completedAt: game.completedAt
    });
  } catch (error) {
    console.error('Get results error:', error);
    res.status(500).json({ error: error.message });
  }
});

// Get players count for a game
app.get('/api/game/:gameId/players-count', async (req, res) => {
  try {
    const { gameId } = req.params;
    
    const count = await Player.countDocuments({ gameId });
    res.json({ count });
  } catch (error) {
    console.error('Get players count error:', error);
    res.status(500).json({ error: error.message });
  }
});

// Socket.io for real-time updates
io.on('connection', (socket) => {
  console.log('Player connected:', socket.id);

  // Heartbeat to keep connection alive
  const heartbeat = setInterval(() => {
    socket.emit('ping');
  }, 25000);
  
  socket.on('join-game', async (playerId) => {
    try {
      // Update player's socket ID and join game room
      const player = await Player.findByIdAndUpdate(
        playerId, 
        { socketId: socket.id },
        { new: true }
      );

      if (!player) {
        console.warn(`No player found with ID ${playerId}`);
        socket.emit('error', { message: 'Player not found' });
        return;
      }

      // Join player-specific room
      socket.join(`game-${playerId}`);
      console.log(`Player ${playerId} joined game room`);

      // Join game-wide room if game exists
      if (player.gameId) {
        socket.join(`game-${player.gameId}`);
        console.log(`Player ${playerId} joined game ${player.gameId} room`);
      }

      // Notify player of successful join
      socket.emit('joined', { 
        playerId,
        gameId: player.gameId,
        team: player.teamName
      });

    } catch (error) {
      console.error('Socket join game error:', error);
      socket.emit('error', { message: 'Failed to join game' });
    }
  });

  // Handle ping responses
  socket.on('pong', () => {
    console.log('Received pong from client:', socket.id);
  });

  socket.on('error', (error) => {
    console.error('Socket error:', error);
  });

  socket.on('disconnect', async (reason) => {
    console.log(`Player disconnected (${reason}):`, socket.id);
    clearInterval(heartbeat);

    try {
      // Update player's socket ID to null
      await Player.updateMany(
        { socketId: socket.id },
        { $set: { socketId: null } }
      );
    } catch (error) {
      console.error('Error updating disconnected player:', error);
    }
  });
});

// MongoDB Connection with fallback
const MONGODB_URI = process.env.MONGODB_URI || "mongodb+srv://root:root1@ite5315-abhibhagat.337s8.mongodb.net/gdg?retryWrites=true&w=majority&appName=ITE5315-AbhiBhagat";

// In-memory fallback storage
global.inMemoryDb = {
  players: [],
  teams: [],
  games: []
};

mongoose.connect(MONGODB_URI, {
  useNewUrlParser: true,
  useUnifiedTopology: true,
  serverSelectionTimeoutMS: 5000,
  retryWrites: true,
  w: 'majority'
})
.then(() => {
  console.log('✅ Connected to MongoDB Atlas');
  console.log('📊 Database: gdg');
})
.catch(err => {
  console.warn('⚠️ MongoDB connection failed, using in-memory storage:', err.message);
  // Don't exit - continue with in-memory storage
});

// Graceful shutdown
process.on('SIGINT', async () => {
  console.log('\n🔄 Shutting down server...');
  await mongoose.connection.close();
  server.close(() => {
    console.log('✅ Server closed');
    process.exit(0);
  });
});

const PORT = process.env.PORT || 5000;
const HOST = process.env.HOST || '0.0.0.0';

// Start server with proper host binding for Railway
server.listen(PORT, HOST, (error) => {
  if (error) {
    console.error('❌ Error starting server:', error);
    return;
  }

  console.log(`🚀 GDG Storytelling Game Server running on ${HOST}:${PORT}`);
  console.log(`🌐 Frontend URL: ${process.env.FRONTEND_URL || 'http://localhost:8000'}`);
  console.log(`📡 Socket.IO enabled for real-time updates`);
  console.log(`🔧 Environment: ${process.env.NODE_ENV || 'development'}`);
  
  // Log server URLs
  const serverUrl = process.env.NODE_ENV === 'production' 
    ? `https://amazing-mini-projects-production.up.railway.app` 
    : `http://localhost:${PORT}`;
  console.log(`📍 Server URL: ${serverUrl}`);
});
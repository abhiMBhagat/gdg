const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const http = require('http');
const socketIo = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);

// CORS configuration
const io = socketIo(server, {
  cors: {
    origin: process.env.FRONTEND_URL || "http://localhost:8000",
    methods: ["GET", "POST"],
    credentials: true
  }
});

// Middleware
app.use(cors({
  origin: process.env.FRONTEND_URL || "http://localhost:8000",
  credentials: true
}));
app.use(express.json());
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
  
  // Find or create the team
  let team = await Team.findOne({ 
    name: bestMatch.teamName,
    gameId: (await Player.findById(playerId)).gameId
  });

  if (!team) {
    team = new Team({
      name: bestMatch.teamName,
      members: [],
      answers: TEAM_PROFILES[bestMatch.teamName],
      gameId: (await Player.findById(playerId)).gameId
    });
    await team.save();
  }

  // Add player to team
  team.members.push(playerId);
  await team.save();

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
  res.json({ status: 'OK', message: 'GDG Storytelling Game API is running' });
});

// Join game endpoint
app.post('/api/join-game', async (req, res) => {
  try {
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
app.post('/api/submit-answers', async (req, res) => {
  try {
    const { playerId, answers } = req.body;
    
    if (!playerId || !answers) {
      return res.status(400).json({ error: 'PlayerId and answers are required' });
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
    io.to(player.socketId || '').emit('team-assigned', {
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

    // Update game status to grouping
    await Game.findOneAndUpdate(
      { gameId: player.gameId },
      { status: 'grouping' }
    );

    res.json({ 
      success: true, 
      teamAssigned: true,
      teamName: team.name,
      matchPercentage: matchPercentage,
      gameStatus: 'grouping'
    });
  } catch (error) {
    console.error('Submit answers error:', error);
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
  
  socket.on('join-game', async (playerId) => {
    try {
      await Player.findByIdAndUpdate(playerId, { socketId: socket.id });
      socket.join(`game-${playerId}`);
      console.log(`Player ${playerId} joined game room`);
    } catch (error) {
      console.error('Socket join game error:', error);
    }
  });

  socket.on('disconnect', () => {
    console.log('Player disconnected:', socket.id);
  });
});

// MongoDB Connection
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb+srv://root:root1@ite5315-abhibhagat.337s8.mongodb.net/gdg?retryWrites=true&w=majority&appName=ITE5315-AbhiBhagat';

mongoose.connect(MONGODB_URI, {
  useNewUrlParser: true,
  useUnifiedTopology: true,
})
.then(() => {
  console.log('✅ Connected to MongoDB Atlas');
  console.log('📊 Database: gdg');
})
.catch(err => {
  console.error('❌ MongoDB connection error:', err);
  process.exit(1);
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
server.listen(PORT, () => {
  console.log(`🚀 GDG Storytelling Game Server running on port ${PORT}`);
  console.log(`🌐 Frontend URL: ${process.env.FRONTEND_URL || 'http://localhost:8000'}`);
  console.log(`📡 Socket.IO enabled for real-time updates`);
});

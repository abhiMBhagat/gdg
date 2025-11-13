// Game state management
class StorytellingGame {
    constructor() {
        this.players = [];
        this.currentPlayer = null;
        this.gameState = 'landing';
        this.teams = [];
        this.stories = [];
        this.gameId = this.generateGameId();
        // Resolve API base dynamically:
        // 1. If hosting injects a runtime config, set window.API_BASE_URL to the backend origin (no /api)
        // 2. If running locally (dev), use localhost:5001
        // 3. Otherwise use the page origin (assumes backend is served from same host)
        const resolvedApiHost = (window.API_BASE_URL && window.API_BASE_URL !== '')
            ? window.API_BASE_URL.replace(/\/$/, '')
            : ((window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
                ? `${window.location.protocol}//${window.location.hostname}:5000`
                : `${window.location.protocol}//${window.location.host}`);

        this.resolvedApiHost = resolvedApiHost;
        this.apiBaseUrl = `${resolvedApiHost}/api`;
        this.socket = null;
        this.recognition = null;
        this.isRecording = false;
        this.transcriptText = '';
        this.generatedImageUrl = null;
        this.currentTeam = null;
        this.init();
    }

    init() {
        this.bindEvents();
        this.initializeSocket();
        this.loadGameState();
    }

    generateGameId() {
        return 'game_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
    }

    initializeSocket() {
        // Try to initialize Socket.IO connection; if it fails, continue with client-side demo
        try {
            // Connect Socket.IO to the backend host deduced above.
            // Host can be overridden at runtime by setting window.SOCKET_URL (origin, no path).
            const socketHost = (window.SOCKET_URL && window.SOCKET_URL !== '') ? window.SOCKET_URL.replace(/\/$/, '') : this.resolvedApiHost;
            this.socket = io(socketHost, { path: '/socket.io' });

            this.socket.on('connect', () => {
                console.log('Connected to server');
            });

            this.socket.on('team-assigned', (data) => {
                console.log('Team assigned:', data);
                this.handleTeamAssigned(data);
            });

            this.socket.on('teams-created', (data) => {
                console.log('Teams created:', data);
                this.handleTeamsCreated(data);
            });

            this.socket.on('game-completed', (data) => {
                console.log('Game completed:', data);
                this.handleGameCompleted(data);
            });

            this.socket.on('disconnect', () => {
                console.log('Disconnected from server');
            });
        } catch (e) {
            console.warn('Socket.IO not available, running in offline/demo mode');
            this.socket = null;
            // mark backend as unavailable so API calls can fallback
            this.backendAvailable = false;
        }
    }

    bindEvents() {
        // Landing page
        document.getElementById('join-form').addEventListener('submit', (e) => {
            e.preventDefault();
            this.joinGame();
        });

        // Questions page
        document.getElementById('questions-form').addEventListener('submit', (e) => {
            e.preventDefault();
            this.submitAnswers();
        });

        // Story page
        document.getElementById('ai-suggest').addEventListener('click', () => {
            this.getAISuggestion();
        });

        document.getElementById('submit-story').addEventListener('click', () => {
            this.submitStory();
        });

        // Speech recording controls
        document.getElementById('start-recording').addEventListener('click', () => this.startRecording());
        document.getElementById('stop-recording').addEventListener('click', () => this.stopRecording());
        document.getElementById('continue-after-image').addEventListener('click', () => this.continueAfterImage());
        document.getElementById('skip-recording').addEventListener('click', () => this.skipRecording());
    }

    async joinGame() {
        const name = document.getElementById('player-name').value.trim();
        if (!name) return;

        try {
            const response = await fetch(`${this.apiBaseUrl}/join-game`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    name: name,
                    gameId: this.gameId
                })
            });

            if (!response.ok) {
                throw new Error('Failed to join game');
            }

            const data = await response.json();
            this.currentPlayer = {
                id: data.playerId,
                name: data.name,
                gameId: data.gameId,
                answers: {},
                team: null
            };

            // Join socket room
            this.socket.emit('join-game', this.currentPlayer.id);
            
            this.showPage('questions');
        } catch (error) {
            console.warn('Join game error, falling back to local demo:', error);
            // Fallback to client-side demo (no backend)
            this.localJoinFallback(name);
        }
    }

    async submitAnswers() {
        const formData = new FormData(document.getElementById('questions-form'));
        const answers = {};
        
        for (let [key, value] of formData.entries()) {
            answers[key] = value;
        }

        // Check if all questions are answered
        const requiredQuestions = ['element', 'adventure', 'energy', 'time', 'innovation'];
        const answeredQuestions = Object.keys(answers);
        
        if (answeredQuestions.length !== requiredQuestions.length) {
            alert('Please answer all questions before submitting.');
            return;
        }

        try {
            const response = await fetch(`${this.apiBaseUrl}/submit-answers`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    playerId: this.currentPlayer.id,
                    answers: answers
                })
            });

            if (!response.ok) {
                throw new Error('Failed to submit answers');
            }

            const data = await response.json();
            this.currentPlayer.answers = answers;

            if (data.teamAssigned) {
                // Store team info for video generation
                this.currentTeam = {
                    id: data.teamId || null,
                    name: data.teamName,
                    matchPercentage: data.matchPercentage
                };
                // Show team assignment popup
                this.showTeamAssignmentPopup(data.teamName, data.matchPercentage);
            } else {
                // Still waiting for more players
                this.showPage('waiting');
                this.startPollingForPlayers();
            }
        } catch (error) {
            console.warn('Submit answers failed, using local grouping fallback:', error);
            // store answers locally and run client-side grouping demo
            this.currentPlayer.answers = answers;
            // add current player to local players list and create teams
            this.players.push({
                id: this.currentPlayer.id || Date.now().toString() + Math.random(),
                name: this.currentPlayer.name,
                answers: answers,
                team: null
            });
            // create some demo players and group
            this.createTeams();
        }
    }

    // Fallback join when backend is not available: set current player and proceed with client-side demo
    localJoinFallback(name) {
        this.currentPlayer = {
            id: Date.now().toString() + Math.random(),
            name: name,
            gameId: this.gameId,
            answers: {},
            team: null
        };

        // Add current player to local players pool
        this.players.push({
            id: this.currentPlayer.id,
            name: this.currentPlayer.name,
            answers: {},
            team: null
        });

        // Move to questions page in the UI
        this.showPage('questions');
    }

    startPollingForPlayers() {
        this.playerPollingInterval = setInterval(async () => {
            try {
                const response = await fetch(`${this.apiBaseUrl}/game/${this.gameId}/players-count`);
                const data = await response.json();
                document.getElementById('count').textContent = data.count;
            } catch (error) {
                console.error('Polling error:', error);
            }
        }, 2000);
    }

    startPollingForTeams() {
        this.teamPollingInterval = setInterval(async () => {
            try {
                const response = await fetch(`${this.apiBaseUrl}/player/${this.currentPlayer.id}/team`);
                if (response.ok) {
                    const teamData = await response.json();
                    this.showTeamInfo(teamData);
                    this.showPage('grouping');
                    clearInterval(this.teamPollingInterval);
                }
            } catch (error) {
                console.error('Team polling error:', error);
            }
        }, 2000);
    }

    showTeamAssignmentPopup(teamName, matchPercentage) {
        document.getElementById('assigned-team-name').textContent = teamName;
        document.getElementById('match-percentage').textContent = `Match: ${matchPercentage}%`;
        
        // Show popup
        document.getElementById('team-assignment-popup').classList.add('active');
        
        // Bind continue button - navigate to speech recording page
        document.getElementById('continue-to-team').onclick = () => {
            this.hideTeamAssignmentPopup();
            this.showSpeechRecordingPage();
        };
    }

    hideTeamAssignmentPopup() {
        document.getElementById('team-assignment-popup').classList.remove('active');
    }

    showSpeechRecordingPage() {
        this.showPage('speech-recording');
        this.initializeSpeechRecognition();
    }

    initializeSpeechRecognition() {
        // Check if browser supports Web Speech API
        if ('webkitSpeechRecognition' in window || 'SpeechRecognition' in window) {
            const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
            this.recognition = new SpeechRecognition();
            
            this.recognition.continuous = true;
            this.recognition.interimResults = true;
            this.recognition.lang = 'en-US';
            
            this.recognition.onstart = () => {
                this.isRecording = true;
                document.getElementById('recording-status').textContent = '🎤 Recording... Speak now!';
                document.getElementById('recording-status').classList.add('recording');
                document.getElementById('start-recording').classList.add('recording');
                document.getElementById('start-recording').style.display = 'none';
                document.getElementById('stop-recording').style.display = 'block';
            };
            
            this.recognition.onresult = (event) => {
                let interimTranscript = '';
                let finalTranscript = '';
                
                for (let i = event.resultIndex; i < event.results.length; i++) {
                    const transcript = event.results[i][0].transcript;
                    if (event.results[i].isFinal) {
                        finalTranscript += transcript + ' ';
                    } else {
                        interimTranscript += transcript;
                    }
                }
                
                this.transcriptText += finalTranscript;
                const transcriptElement = document.getElementById('transcript-preview');
                transcriptElement.innerHTML = `
                    <h4>Transcript:</h4>
                    <div class="transcript-text">
                        ${this.transcriptText}
                        <span style="color: #999;">${interimTranscript}</span>
                    </div>
                `;
            };
            
            this.recognition.onerror = (event) => {
                console.error('Speech recognition error:', event.error);
                if (event.error !== 'no-speech') {
                    alert('Speech recognition error: ' + event.error);
                }
                this.stopRecording();
            };
            
            this.recognition.onend = () => {
                this.isRecording = false;
                document.getElementById('recording-status').textContent = 'Recording stopped.';
                document.getElementById('recording-status').classList.remove('recording');
                document.getElementById('start-recording').classList.remove('recording');
                document.getElementById('start-recording').style.display = 'block';
                document.getElementById('stop-recording').style.display = 'none';
                
                // If we have transcript, show generate image button
                if (this.transcriptText.trim()) {
                    this.showGenerateImageButton();
                }
            };
        } else {
            document.getElementById('recording-status').innerHTML = '<p style="color: #ea4335;">⚠️ Your browser does not support speech recognition. Please use Chrome or Edge.</p>';
        }
    }

    async startRecording() {
        if (!this.recognition) {
            if ('webkitSpeechRecognition' in window || 'SpeechRecognition' in window) {
                this.initializeSpeechRecognition();
            } else {
                alert('Speech recognition not available. Please use a supported browser (Chrome or Edge).');
                return;
            }
        }
        
        try {
            // Add pre-written starter text
            const storyStarters = [
                'Once upon a time, ',
                'Long ago in a distant land, ',
                'In a world where magic exists, ',
                'Once upon a time, in a faraway kingdom, ',
                'Long, long ago, '
            ];
            const randomStarter = storyStarters[Math.floor(Math.random() * storyStarters.length)];
            this.transcriptText = randomStarter;
            
            // Display the starter text in the transcript preview
            const transcriptElement = document.getElementById('transcript-preview');
            transcriptElement.innerHTML = `
                <h4>Transcript:</h4>
                <div class="transcript-text">
                    ${this.transcriptText}
                </div>
            `;
            
            this.recognition.start();
        } catch (error) {
            console.error('Error starting recording:', error);
            if (error.name !== 'InvalidStateError') {
                alert('Failed to start recording. Please try again.');
            }
        }
    }

    stopRecording() {
        if (this.recognition && this.isRecording) {
            this.recognition.stop();
        }
    }

    showGenerateImageButton() {
        const transcriptPreview = document.getElementById('transcript-preview');
        let generateButton = transcriptPreview.querySelector('.generate-image-btn');
        
        if (!generateButton) {
            generateButton = document.createElement('button');
            generateButton.className = 'btn btn-primary generate-image-btn';
            generateButton.textContent = 'Generate AI image';
            generateButton.style.marginTop = '1rem';
            generateButton.onclick = () => this.generateImage();
            transcriptPreview.appendChild(generateButton);
        }
    }

    async generateImage() {
        if (!this.transcriptText.trim()) {
            alert('Please record some speech first.');
            return;
        }
        
        document.getElementById('image-generation').style.display = 'block';
        document.getElementById('recording-controls').style.opacity = '0.5';
        document.getElementById('recording-controls').style.pointerEvents = 'none';
        
        try {
            const response = await fetch(`${this.apiBaseUrl}/generate-image`.trim(), {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    transcript: this.transcriptText,
                    teamName: this.currentPlayer?.teamName || 'Unknown Team',
                    playerId: this.currentPlayer?.id
                })
            });
            
            if (!response.ok) {
                const errorData = await response.json().catch(() => ({ error: 'Failed to generate image' }));
                throw new Error(errorData.error || 'Failed to generate image');
            }
            
            const data = await response.json();
            this.generatedImageUrl = data.imageUrl;
            
            // Show image
            document.getElementById('image-generation').style.display = 'none';
            document.getElementById('generated-image-container').style.display = 'block';
            document.getElementById('generated-image').src = data.imageUrl;
            document.getElementById('generated-image').alt = 'Generated story image';
            
            // Save image URL to player/team
            if (this.currentTeam?.id) {
                await this.saveImageToTeam(data.imageUrl);
            }
            
        } catch (error) {
            console.error('Error generating image:', error);
            alert('Failed to generate image: ' + error.message);
            document.getElementById('image-generation').style.display = 'none';
        } finally {
            document.getElementById('recording-controls').style.opacity = '1';
            document.getElementById('recording-controls').style.pointerEvents = 'auto';
        }
    }

    async saveImageToTeam(imageUrl) {
        try {
            await fetch(`${this.apiBaseUrl}/save-image`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    teamId: this.currentTeam?.id,
                    imageUrl: imageUrl,
                    transcript: this.transcriptText
                })
            });
        } catch (error) {
            console.error('Error saving image:', error);
        }
    }

    continueAfterImage() {
        this.showPage('grouping');
    }

    skipRecording() {
        this.showPage('grouping');
    }

    handleTeamAssigned(data) {
        if (data.gameId === this.gameId) {
            this.showTeamInfo(data.team);
            this.showPage('grouping');
        }
    }

    handleGameCompleted(data) {
        if (data.gameId === this.gameId) {
            this.displayAllStories(data.teams);
            this.showPage('winner');
        }
    }

    createTeams() {
        // Add demo players to the game
        const demoPlayers = [
            { name: 'Abhi', answers: { color: 'blue', element: 'water', time: 'morning', place: 'ocean', power: 'flight' }},
            { name: 'Steve', answers: { color: 'red', element: 'fire', time: 'evening', place: 'mountain', power: 'strength' }},
            { name: 'Arvind', answers: { color: 'green', element: 'earth', time: 'afternoon', place: 'forest', power: 'telepathy' }},
            { name: 'Elon', answers: { color: 'purple', element: 'air', time: 'night', place: 'city', power: 'invisibility' }}
        ];

        demoPlayers.forEach(player => {
            this.players.push({
                id: Date.now().toString() + Math.random(),
                name: player.name,
                answers: player.answers,
                team: null
            });
        });

        // Group players based on answer similarity
        this.teams = this.groupPlayersBySimilarity();
        this.assignTeamNames();
        
        // Find current player's team
        const currentPlayerTeam = this.teams.find(team => 
            team.members.some(member => member.id === this.currentPlayer.id)
        );

        this.currentPlayer.team = currentPlayerTeam;
        this.showTeamInfo(currentPlayerTeam);
        this.showPage('grouping');
    }

    groupPlayersBySimilarity() {
        const teams = [];
        const processed = new Set();

        this.players.forEach(player => {
            if (processed.has(player.id)) return;

            const team = {
                id: Date.now().toString() + Math.random(),
                name: '',
                members: [player],
                answers: { ...player.answers }
            };

            // Find similar players
            this.players.forEach(otherPlayer => {
                if (otherPlayer.id === player.id || processed.has(otherPlayer.id)) return;

                const similarity = this.calculateSimilarity(player.answers, otherPlayer.answers);
                if (similarity >= 0.4) { // 40% similarity threshold
                    team.members.push(otherPlayer);
                    processed.add(otherPlayer.id);
                }
            });

            processed.add(player.id);
            teams.push(team);
        });

        return teams;
    }

    calculateSimilarity(answers1, answers2) {
        const questions = Object.keys(answers1);
        let matches = 0;

        questions.forEach(question => {
            if (answers1[question] === answers2[question]) {
                matches++;
            }
        });

        return matches / questions.length;
    }

    assignTeamNames() {
        const googleCloudServices = [
            'BigQuery', 'Vertex AI', 'Cloud Run', 'Cloud Storage', 'Cloud Functions'
        ];

        this.teams.forEach((team, index) => {
            team.name = googleCloudServices[index] || `Team ${index + 1}`;
            team.members.forEach(member => {
                member.team = team;
            });
        });
    }

    showTeamInfo(teamData) {
        // Update the page title to show the actual team name
        document.getElementById('team-page-title').textContent = teamData.teamName;
        
        // Also update story page title for when user navigates there
        document.getElementById('story-page-title').textContent = `Create ${teamData.teamName} Story`;
        document.getElementById('story-team-profile-title').textContent = `${teamData.teamName} Team's Profile`;
        
        document.getElementById('team-name').textContent = teamData.teamName;
        
        const membersHtml = teamData.members.map(member => 
            `<span class="member">${member.name}</span>`
        ).join('');
        document.getElementById('team-members').innerHTML = membersHtml;

        const answersHtml = Object.entries(teamData.answers).map(([question, answer]) => 
            `<div class="answer-item">${this.formatQuestion(question)}: ${answer}</div>`
        ).join('');
        document.getElementById('team-answers').innerHTML = answersHtml;

        // Store team info for story creation
        this.currentTeam = teamData;
    }

    formatQuestion(question) {
        const questionMap = {
            element: 'Element',
            adventure: 'Adventure Setting',
            energy: 'Energy Type',
            time: 'Time of Day',
            innovation: 'Innovation Focus'
        };
        return questionMap[question] || question;
    }

    showPage(pageId) {
        document.querySelectorAll('.page').forEach(page => {
            page.classList.remove('active');
        });
        document.getElementById(pageId + '-page').classList.add('active');
    }

    async getAISuggestion() {
        const button = document.getElementById('ai-suggest');
        const originalText = button.textContent;
        button.textContent = 'Generating...';
        button.disabled = true;

        try {
            // Simulate AI suggestion (replace with actual API call)
            const suggestion = await this.generateStorySuggestion();
            document.getElementById('story-text').value = suggestion;
        } catch (error) {
            console.error('Error generating AI suggestion:', error);
            alert('Sorry, couldn\'t generate a suggestion right now. Please try again.');
        } finally {
            button.textContent = originalText;
            button.disabled = false;
        }
    }

    async generateStorySuggestion() {
        // Simulate API delay
        await new Promise(resolve => setTimeout(resolve, 2000));

        const teamAnswers = this.currentTeam.answers;
        const teamName = this.currentTeam.teamName || this.currentTeam.name;
        
        const suggestions = {
            'BigQuery': `The ${teamName} team embarked on a data-driven adventure! With their ${teamAnswers.element} spirit and ${teamAnswers.adventure} energy, they discovered hidden patterns in the ${teamAnswers.time} sky. Using their ${teamAnswers.innovation} abilities, they transformed the ${teamAnswers.adventure} into a realm of infinite possibilities, where every query revealed a new story waiting to be told.`,
            'Vertex AI': `The ${teamName} team became the architects of intelligence! Guided by their ${teamAnswers.element} intuition and ${teamAnswers.adventure} wisdom, they crafted AI systems that understood the rhythm of ${teamAnswers.time}. In the depths of the ${teamAnswers.adventure}, they discovered that true intelligence comes not from ${teamAnswers.innovation}, but from understanding the stories that connect us all.`,
            'Cloud Run': `The ${teamName} team raced across the digital sky! With ${teamAnswers.element} determination and ${teamAnswers.adventure} agility, they built applications that danced through the ${teamAnswers.time} clouds. Their ${teamAnswers.innovation} allowed them to scale mountains of code, transforming the ${teamAnswers.adventure} into a playground where every idea could run free and wild.`,
            'Cloud Storage': `The ${teamName} team became the keepers of digital memories! In their ${teamAnswers.element} vaults, they stored stories of ${teamAnswers.adventure} adventures that unfolded during ${teamAnswers.time}. With ${teamAnswers.innovation} precision, they organized the chaos of the ${teamAnswers.adventure}, creating a sanctuary where every byte told a tale of innovation and wonder.`
        };

        return suggestions[teamName] || `The ${teamName} team embarked on an incredible journey! With their ${teamAnswers.element} spirit and ${teamAnswers.adventure} energy, they explored the mysteries of ${teamAnswers.time} in the magical ${teamAnswers.adventure}. Their ${teamAnswers.innovation} abilities helped them overcome every challenge, creating a story that would be told for generations to come.`;
    }

    async submitStory() {
        const storyText = document.getElementById('story-text').value.trim();
        if (!storyText) {
            alert('Please write a story before submitting.');
            return;
        }

        try {
            const response = await fetch(`${this.apiBaseUrl}/submit-story`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    teamId: this.currentTeam.teamId,
                    story: storyText
                })
            });

            if (!response.ok) {
                throw new Error('Failed to submit story');
            }

            const data = await response.json();
            
            if (data.gameCompleted) {
                // Game is completed, get final results
                this.getGameResults();
            } else {
                // Still waiting for other teams
                alert('Story submitted! Waiting for other teams to finish...');
            }
        } catch (error) {
            console.error('Submit story error:', error);
            alert('Failed to submit story. Please try again.');
        }
    }

    async getGameResults() {
        try {
            const response = await fetch(`${this.apiBaseUrl}/game/${this.gameId}/results`);
            const data = await response.json();
            this.displayAllStories(data.teams);
            this.showPage('winner');
        } catch (error) {
            console.error('Get results error:', error);
        }
    }

    displayAllStories(teams) {
        const storiesContainer = document.getElementById('all-stories');
        storiesContainer.innerHTML = '';

        // Randomly select a winner
        const winnerIndex = Math.floor(Math.random() * teams.length);
        const winner = teams[winnerIndex];

        teams.forEach((team, index) => {
            const storyCard = document.createElement('div');
            storyCard.className = `story-card ${index === winnerIndex ? 'winner' : ''}`;
            
            storyCard.innerHTML = `
                <h3>${team.name} Team</h3>
                <div class="team-members">Members: ${team.members.join(', ')}</div>
                <div class="story-text">${team.story}</div>
            `;

            storiesContainer.appendChild(storyCard);
        });

        // Display winner announcement
        const winnerAnnouncement = document.getElementById('winner-announcement');
        winnerAnnouncement.innerHTML = `
            <h2>🏆 Congratulations!</h2>
            <p>The <strong>${winner.name} Team</strong> wins this round!</p>
            <p>Their story captured the essence of teamwork and creativity.</p>
        `;
    }

    generateRandomStory(team) {
        const storyTemplates = [
            `The ${team.name} team discovered a hidden realm where ${team.answers.color} crystals pulsed with ${team.answers.element} energy. During ${team.answers.time}, they used their ${team.answers.power} to unlock the secrets of the ancient ${team.answers.place}, creating a legend that would inspire future adventurers.`,
            `In the mystical ${team.answers.place}, the ${team.name} team found themselves surrounded by ${team.answers.color} auroras that danced with ${team.answers.element} spirits. As ${team.answers.time} approached, their ${team.answers.power} abilities awakened, transforming them into guardians of an eternal story.`,
            `The ${team.name} team's journey began when they discovered a ${team.answers.color} portal in the ${team.answers.place}. With ${team.answers.element} magic flowing through their veins, they harnessed the power of ${team.answers.time} and used their ${team.answers.power} to rewrite the very fabric of reality itself.`
        ];

        return storyTemplates[Math.floor(Math.random() * storyTemplates.length)];
    }

    displayAllStories() {
        const storiesContainer = document.getElementById('all-stories');
        storiesContainer.innerHTML = '';

        // Randomly select a winner
        const winnerIndex = Math.floor(Math.random() * this.stories.length);
        const winner = this.stories[winnerIndex];

        this.stories.forEach((story, index) => {
            const storyCard = document.createElement('div');
            storyCard.className = `story-card ${index === winnerIndex ? 'winner' : ''}`;
            
            storyCard.innerHTML = `
                <h3>${story.teamName} Team</h3>
                <div class="team-members">Members: ${story.members.join(', ')}</div>
                <div class="story-text">${story.story}</div>
            `;

            storiesContainer.appendChild(storyCard);
        });

        // Display winner announcement
        const winnerAnnouncement = document.getElementById('winner-announcement');
        winnerAnnouncement.innerHTML = `
            <h2>🏆 Congratulations!</h2>
            <p>The <strong>${winner.teamName} Team</strong> wins this round!</p>
            <p>Their story captured the essence of teamwork and creativity.</p>
        `;
    }

    async loadGameState() {
        // Check if there's a saved player in localStorage for fallback
        const savedState = localStorage.getItem('storytellingGame');
        if (savedState) {
            try {
                const gameState = JSON.parse(savedState);
                if (gameState.currentPlayer) {
                    // Restore current player for continuity
                    this.currentPlayer = gameState.currentPlayer;
                }
            } catch (error) {
                console.error('Error loading saved state:', error);
            }
        }
    }
}

// Initialize the game when the page loads
document.addEventListener('DOMContentLoaded', () => {
    new StorytellingGame();
});

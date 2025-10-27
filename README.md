# 🎭 GDG Storytelling Game

A lightweight, team-based storytelling game designed for Google Developer Groups (GDG) DevFest events. Players answer personality questions, get grouped with similar teammates, and collaborate to create amazing stories!

## ✨ Features

- **🎯 Interactive Landing Page**: Players enter their name to join the game
- **❓ Personality Questions**: 5 choice-based questions to determine team compatibility
- **👥 Smart Grouping**: Players are grouped based on answer similarity
- **🏷️ Google Cloud Themed Teams**: Teams named after Google Cloud services (BigQuery, Vertex AI, Cloud Run, etc.)
- **📖 Story Creation**: Teams collaborate to write stories based on their collective answers
- **🤖 AI Story Suggestions**: Optional AI-powered story prompts (simulated)
- **🏆 Winner Announcement**: Display all team stories with a randomly selected winner
- **📱 Mobile-Friendly**: Responsive design that works on all devices
- **🎨 Google DevFest Theme**: Beautiful UI with Google's brand colors

## 🚀 Quick Start

### Local Development

1. **Clone or download the project files**
2. **Start a local server** (choose one):

   **Python 3:**
   ```bash
   python -m http.server 8000
   ```

   **Python 2:**
   ```bash
   python -m SimpleHTTPServer 8000
   ```

   **Node.js:**
   ```bash
   npx serve .
   ```

   **PHP:**
   ```bash
   php -S localhost:8000
   ```

3. **Open your browser** and go to `http://localhost:8000`

### Offline / Demo Mode

If you don't have a backend or MongoDB running, the frontend will automatically fall back to a client-side demo mode. In this mode the game uses in-memory demo players and client-side grouping so you can try the full UI without configuring a server or database.

To use the offline/demo mode simply start a static server (see above) and open the site — no additional setup is required.

### File Structure

```
gdg-storytelling-game/
├── index.html          # Main HTML file
├── styles.css          # CSS styling with Google DevFest theme
├── script.js           # JavaScript game logic
├── package.json        # Project configuration
├── vercel.json         # Vercel deployment config
├── netlify.toml        # Netlify deployment config
├── railway.json        # Railway deployment config
└── README.md           # This file
```

## 🌐 Free Deployment Options

### Option 1: Vercel (Recommended)

1. **Sign up** at [vercel.com](https://vercel.com)
2. **Connect your GitHub** account
3. **Create a new repository** and upload these files
4. **Import the project** in Vercel dashboard
5. **Deploy** - Vercel will automatically detect the static site

**Manual deployment:**
```bash
# Install Vercel CLI
npm i -g vercel

# Deploy
vercel --prod
```

### Option 2: Netlify

1. **Sign up** at [netlify.com](https://netlify.com)
2. **Drag and drop** the project folder to Netlify's deploy area
3. **Or connect GitHub** and select your repository
4. **Deploy** - Netlify will automatically build and deploy

**Manual deployment:**
```bash
# Install Netlify CLI
npm i -g netlify-cli

# Deploy
netlify deploy --prod --dir .
```

### Option 3: Railway

1. **Sign up** at [railway.app](https://railway.app)
2. **Create a new project**
3. **Connect your GitHub** repository
4. **Deploy** - Railway will automatically detect the static site

### Option 4: GitHub Pages

1. **Create a GitHub repository**
2. **Upload all files** to the repository
3. **Go to Settings > Pages**
4. **Select source**: Deploy from a branch
5. **Choose main branch** and deploy

## 🎮 How to Play

1. **Join the Game**: Enter your name on the landing page
2. **Answer Questions**: Complete 5 personality questions:
   - Favorite color
   - Preferred element (fire, water, earth, air)
   - Favorite time of day
   - Adventure destination
   - Superpower choice
3. **Wait for Grouping**: The system groups players based on similar answers
4. **Meet Your Team**: See your Google Cloud-themed team name and members
5. **Create a Story**: Collaborate with your team to write an amazing story
6. **Get AI Suggestions**: Use the optional AI story generator for inspiration
7. **Submit & Compete**: Submit your story and see all team creations
8. **Celebrate**: Announce the winning team!

## 🛠️ Customization

### Adding Real AI Integration

To integrate with actual AI APIs, modify the `generateStorySuggestion()` function in `script.js`:

```javascript
async generateStorySuggestion() {
    const teamAnswers = this.currentTeam.answers;
    const prompt = `Create a story for a team with these characteristics: ${JSON.stringify(teamAnswers)}`;
    
    // Replace with actual API call
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
            'Authorization': `Bearer ${YOUR_API_KEY}`,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({
            model: 'gpt-3.5-turbo',
            messages: [{ role: 'user', content: prompt }]
        })
    });
    
    const data = await response.json();
    return data.choices[0].message.content;
}
```

### Modifying Questions

Edit the questions in `index.html`:

```html
<div class="question">
    <h3>1. Your new question here?</h3>
    <div class="options">
        <label><input type="radio" name="newQuestion" value="option1"> Option 1</label>
        <label><input type="radio" name="newQuestion" value="option2"> Option 2</label>
        <!-- Add more options -->
    </div>
</div>
```

### Changing Team Names

Modify the `assignTeamNames()` function in `script.js`:

```javascript
assignTeamNames() {
    const customTeamNames = [
        'Team Alpha', 'Team Beta', 'Team Gamma', 'Team Delta'
    ];
    
    this.teams.forEach((team, index) => {
        team.name = customTeamNames[index] || `Team ${index + 1}`;
    });
}
```

## 🎨 Styling

The app uses Google's brand colors and modern CSS:

- **Primary Blue**: `#1a73e8`
- **Success Green**: `#34a853`
- **Warning Yellow**: `#fbbc04`
- **Error Red**: `#ea4335`
- **Background**: Google's signature gradient

## 📱 Browser Support

- ✅ Chrome (recommended)
- ✅ Firefox
- ✅ Safari
- ✅ Edge
- ✅ Mobile browsers (iOS Safari, Chrome Mobile)

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Test thoroughly
5. Submit a pull request

## 📄 License

MIT License - feel free to use for your GDG events!

## 🆘 Troubleshooting

### Common Issues

**Local server not working:**
- Make sure you're in the correct directory
- Try a different port: `python -m http.server 3000`
- Check if the port is already in use

**Deployment issues:**
- Ensure all files are uploaded
- Check that `index.html` is in the root directory
- Verify the deployment platform's requirements

**Game not saving progress:**
- Check if localStorage is enabled in your browser
- Clear browser cache and try again

### Getting Help

- Check the browser console for errors
- Ensure JavaScript is enabled
- Try refreshing the page
- Clear localStorage: `localStorage.clear()`

## 🎉 Enjoy Your GDG Event!

This storytelling game is perfect for:
- Ice-breaking sessions
- Team building activities
- Creative workshops
- Networking events
- Conference entertainment

Have fun creating amazing stories together! 🚀

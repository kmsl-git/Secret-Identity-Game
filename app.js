// Import Firebase SDK modules
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import { getDatabase, ref, set, onValue, update } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-database.js";

// --- REPLACE THESE WITH YOUR FIREBASE CONFIG KEYS ---
const firebaseConfig = {
    apiKey: "AIzaSyBd9XWxGuSBZADgf079oM-nTn3w5P3EhUw",
    authDomain: "test-f9688.firebaseapp.com",
    databaseURL: "https://test-f9688-default-rtdb.firebaseio.com",
    projectId: "test-f9688",
    storageBucket: "test-f9688.firebasestorage.app",
    messagingSenderId: "1024579260177",
    appId: "1:1024579260177:web:19e2f5eb0090a659c346b0"
};

// Initialize Firebase Realtime Database
const app = initializeApp(firebaseConfig);
const db = getDatabase(app);

// Local state variables
let myName = "";
let myLobby = "";
let isHost = false;

// Grab screen and button elements from the HTML
const joinScreen = document.getElementById('join-screen');
const lobbyScreen = document.getElementById('lobby-screen');
const gameScreen = document.getElementById('game-screen');
const startBtn = document.getElementById('start-btn');

// --- STEP 1: LOBBY JOINING LOGIC ---
document.getElementById('join-btn').addEventListener('click', () => {
    myName = document.getElementById('player-name').value.trim();
    myLobby = document.getElementById('lobby-password').value.trim().toLowerCase();

    if (!myName || !myLobby) {
        return alert("Please enter both your name and a game password!");
    }

    const lobbyRef = ref(db, `lobbies/${myLobby}`);
    
    // Check if the lobby already exists in Firebase
    onValue(lobbyRef, (snapshot) => {
        const data = snapshot.val();
        if (!data) {
            // Lobby doesn't exist yet, so this player becomes the Host/Game Master
            isHost = true;
            createLobby();
        } else {
            // Lobby exists, join it
            joinExistingLobby(data);
        }
    }, { onlyOnce: true });
});

function createLobby() {
    const updates = {};
    updates[`lobbies/${myLobby}/state`] = "waiting";
    updates[`lobbies/${myLobby}/players/${myName}`] = { identity: "", ready: false, isHost: true };
    
    update(ref(db), updates).then(() => {
        startBtn.classList.remove('hidden'); // Show start button to the host
        listenToLobby();
    });
}

function joinExistingLobby(data) {
    if (data.state !== "waiting") {
        return alert("This game has already started!");
    }
    
    // Write player's details into the database
    set(ref(db, `lobbies/${myLobby}/players/${myName}`), {
        identity: "",
        ready: false,
        isHost: false
    }).then(() => {
        listenToLobby();
    });
}

// --- STEP 2: LOBBY REAL-TIME UPDATE LISTENERS ---
function listenToLobby() {
    joinScreen.classList.add('hidden');
    lobbyScreen.classList.remove('hidden');
    document.getElementById('lobby-title').innerText = `Lobby: ${myLobby.toUpperCase()}`;

    // Continuously listen to Firebase for player additions or state changes
    onValue(ref(db, `lobbies/${myLobby}`), (snapshot) => {
        const data = snapshot.val();
        if (!data) return;

        // 1. Render and update player statuses in real-time
        const playerListDiv = document.getElementById('player-list');
        playerListDiv.innerHTML = "<h3>Players Joined:</h3>";
        let allReady = true;

        Object.keys(data.players).forEach(player => {
            const pInfo = data.players[player];
            const statusText = pInfo.ready ? "✅ Ready" : "⏳ Typing...";
            playerListDiv.innerHTML += `<p><span>${player} ${pInfo.isHost ? '(Host)' : ''}</span> <strong>${statusText}</strong></p>`;
            if (!pInfo.ready) allReady = false;
        });

        // 2. Manage Start Game Button visibility and state (Only host controls this)
        if (isHost) {
            startBtn.disabled = !allReady;
        }

        // 3. Listen for transition to "playing" game state
        if (data.state === "playing" && gameScreen.classList.contains('hidden')) {
            goToGameScreen(data.shuffledIdentities, data.countdownTime);
        }
    });
}

// Player submits their secret identity and signals "Ready"
document.getElementById('ready-btn').addEventListener('click', () => {
    const identity = document.getElementById('secret-identity').value.trim();
    if (!identity) return alert("Please type your secret identity first!");

    update(ref(db, `lobbies/${myLobby}/players/${myName}`), {
        identity: identity,
        ready: true
    });
    
    document.getElementById('ready-btn').disabled = true;
    document.getElementById('ready-btn').innerText = "Waiting for Host...";
});

// Host clicks "Start Game" — collects, counts, shuffles, and starts
startBtn.addEventListener('click', () => {
    onValue(ref(db, `lobbies/${myLobby}/players`), (snapshot) => {
        const players = snapshot.val();
        const playerKeys = Object.keys(players);
        const identities = Object.values(players).map(p => p.identity);
        
        // --- DYNAMIC SCALING TIMER ---
        // Generates exactly 2 seconds per player in the lobby (minimum threshold of 4 seconds)
        const calculatedTime = Math.max(playerKeys.length * 2, 4); 

        // Fisher-Yates shuffle algorithm to scramble the secret identities
        for (let i = identities.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [identities[i], identities[j]] = [identities[j], identities[i]];
        }

        // Write "playing" state, scrambled identities, and timer value directly to Firebase
        update(ref(db, `lobbies/${myLobby}`), {
            state: "playing",
            shuffledIdentities: identities,
            countdownTime: calculatedTime 
        });
    }, { onlyOnce: true });
});

// --- STEP 3: GAMEPLAY SCREEN & COUNTDOWN HIDING ---
function goToGameScreen(identities, countdownTime = 6) {
    lobbyScreen.classList.add('hidden');
    gameScreen.classList.remove('hidden');

    const identityList = document.getElementById('identity-list');
    identityList.innerHTML = "";
    
    // Render our shuffled list of identities
    identities.forEach(identity => {
        identityList.innerHTML += `<li>${identity}</li>`;
    });

    // Run the synchronized countdown timer
    let timeLeft = countdownTime;
    const countdownElement = document.getElementById('countdown');
    countdownElement.innerText = timeLeft; 
    
    const interval = setInterval(() => {
        timeLeft--;
        countdownElement.innerText = timeLeft;
        
        if (timeLeft <= 0) {
            clearInterval(interval);
            
            // Hide secret identities instantly when time reaches 0
            identityList.classList.add('hidden');
            document.getElementById('timer-text').classList.add('hidden');
            document.getElementById('hidden-message').classList.remove('hidden');
        }
    }, 1000);
}
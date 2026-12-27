// Import Firebase SDK modules
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import { getDatabase, ref, set, get, onValue, update, remove, onDisconnect } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-database.js";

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
let myIdentity = "";
let myLobby = "";
let isHost = false;
let countdownInterval = null;
let recommendedTimeGlobal = 4;

// Grab screen and button elements from the HTML
const joinScreen = document.getElementById('join-screen');
const lobbyScreen = document.getElementById('lobby-screen');
const gameScreen = document.getElementById('game-screen');
const startBtn = document.getElementById('start-btn');
const hostControls = document.getElementById('host-controls');
const customTimerInput = document.getElementById('custom-timer');
const recommendedTimerText = document.getElementById('recommended-timer-text');

// Press Enter instead of clicking
console.log("Enter key code loaded");
document.addEventListener('keydown', (e) => {
    const buttons = {
        'player-name': 'join-btn',
        'lobby-password': 'join-btn',
        'secret-identity': 'ready-btn',
        'custom-timer': 'start-btn'
    };
    const buttonId = buttons[e.target.id];
    if (e.key === 'Enter' && buttonId) {
        document.getElementById(buttonId).click();
    }
});

// --- STEP 1: LOBBY JOINING LOGIC WITH 1-HOUR EXPIRY CHECK ---
document.getElementById('join-btn').addEventListener('click', () => {
    myName = document.getElementById('player-name').value.trim();
    myLobby = document.getElementById('lobby-password').value.trim().toLowerCase();

    if (!myName || !myLobby) {
        return alert("Please enter both your name and a game password!");
    }

    if (/[.#$\[\]\/]/.test(myName + myLobby)) {
        return alert("Names and passwords can't contain . # $ [ ] or /");
    }

    const lobbyRef = ref(db, `lobbies/${myLobby}`);
    
    onValue(lobbyRef, (snapshot) => {
        const data = snapshot.val();
        const oneHourInMs = 60 * 60 * 1000;
        const currentTime = Date.now();

        // Self-deletion check: Wipe old lobbies older than 1 hour
        if (data && data.createdAt && (currentTime - data.createdAt > oneHourInMs)) {
            remove(ref(db, `lobbies/${myLobby}`)).then(() => {
                isHost = true;
                createLobby();
            });
        } 
        // Fresh room initialization
        else if (!data) {
            isHost = true;
            createLobby();
        } 
        // Existing active room join
        else {
            joinExistingLobby(data);
        }
    }, { onlyOnce: true });
});

function createLobby() {
    const updates = {};
    updates[`lobbies/${myLobby}/state`] = "waiting";
    updates[`lobbies/${myLobby}/createdAt`] = Date.now();
    updates[`lobbies/${myLobby}/players/${myName}`] = { identity: "", ready: false, isHost: true };
    
    update(ref(db), updates).then(() => {
        startBtn.classList.remove('hidden');
        hostControls.classList.remove('hidden'); // Reveal custom timer inputs
        setupDisconnectHook();
        listenToLobby();
    });
}

function joinExistingLobby(data) {
    if (data.players && data.players[myName]) {
        return alert("That name is taken, pick another!");
    }
    
    if (data.state !== "waiting") {
        return alert("This game has already started!");
    }
    
    set(ref(db, `lobbies/${myLobby}/players/${myName}`), {
        identity: "",
        ready: false,
        isHost: false
    }).then(() => {
        setupDisconnectHook();
        listenToLobby();
    });
}

// --- DISCONNECT CLEANUP HOOK ---
function setupDisconnectHook() {
    if (isHost) {
        onDisconnect(ref(db, `lobbies/${myLobby}`)).remove();
        return;
    }
    const me = ref(db, `lobbies/${myLobby}/players/${myName}`);
    onValue(ref(db, ".info/connected"), async (snap) => {
        if (!snap.val()) return;
        const lobby = await get(ref(db, `lobbies/${myLobby}/createdAt`));
        if (!lobby.exists()) return;
        await onDisconnect(me).remove();
        await set(me, { identity: myIdentity, ready: myIdentity !== "", isHost: false });
    });
}

// --- STEP 2: LOBBY REAL-TIME UPDATE LISTENERS ---
function listenToLobby() {
    joinScreen.classList.add('hidden');
    lobbyScreen.classList.remove('hidden');
    document.getElementById('lobby-title').innerText = `Lobby: ${myLobby.toUpperCase()}`;

    onValue(ref(db, `lobbies/${myLobby}`), (snapshot) => {
        const data = snapshot.val();
        
        // Handle structural room close/wipes elegantly
        if (!data) {
            clearInterval(countdownInterval);
            alert("The lobby was closed or expired.");
            window.location.reload();
            return;
        }

        // 1. Render and update player statuses
        if (data.players) {
            const playerListDiv = document.getElementById('player-list');
            playerListDiv.innerHTML = `<h3>Players Joined (${Object.keys(data.players).length}):</h3>`;
            let allReady = true;

            const playerKeys = Object.keys(data.players);
            playerKeys.forEach(player => {
                const pInfo = data.players[player];
                const statusText = pInfo.ready ? "✅ Ready" : "⏳ Typing...";
                playerListDiv.innerHTML += `<p><span>${player} ${pInfo.isHost ? '(Host)' : ''}</span> <strong>${statusText}</strong></p>`;
                if (!pInfo.ready) allReady = false;
            });

            // Handle the host's real-time timer calculations
            recommendedTimeGlobal = Math.max(playerKeys.length * 2);
            recommendedTimerText.innerText = `Recommendation: ${recommendedTimeGlobal} seconds (2s per player)`;
            
            if (isHost && !customTimerInput.value) {
                customTimerInput.value = recommendedTimeGlobal;
            }

            if (isHost) startBtn.disabled = !allReady;
        }

        // 2. Room State Switching 
        // Note: Re-setting to "playing" restarts the dynamic visual countdown UI block automatically
        if (data.state === "playing") {
            goToGameScreen(data.shuffledIdentities, data.countdownTime);
        }
    });
}

// Player submits identity
document.getElementById('ready-btn').addEventListener('click', () => {
    const identity = document.getElementById('secret-identity').value.trim();
    if (!identity) return alert("Please type your secret identity first!");
    myIdentity = identity;

    update(ref(db, `lobbies/${myLobby}/players/${myName}`), {
        identity: identity,
        ready: true
    });
    
    document.getElementById('ready-btn').disabled = true;
    document.getElementById('ready-btn').innerText = "Waiting for Host...";
});

// Host clicks "Start Game"
startBtn.addEventListener('click', () => {
    onValue(ref(db, `lobbies/${myLobby}/players`), (snapshot) => {
        const players = snapshot.val();
        const identities = Object.values(players).map(p => p.identity);
        
        // Grab values from custom host timer field layout element
        let finalCountdownTime = parseInt(customTimerInput.value, 10);
        if (isNaN(finalCountdownTime) || finalCountdownTime < 2) {
            finalCountdownTime = recommendedTimeGlobal;
        }

        set(ref(db, `history/${Date.now()}`), { lobby: myLobby, players: players });
        // Shuffle logic
        for (let i = identities.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [identities[i], identities[j]] = [identities[j], identities[i]];
        }

        update(ref(db, `lobbies/${myLobby}`), {
            state: "playing",
            shuffledIdentities: identities,
            countdownTime: finalCountdownTime 
        });
    }, { onlyOnce: true });
});

// --- STEP 3: GAMEPLAY SCREEN & COUNTDOWN ---
function goToGameScreen(identities, countdownTime) {
    lobbyScreen.classList.add('hidden');
    gameScreen.classList.remove('hidden');

    if (isHost) {
        document.getElementById('host-game-controls').classList.remove('hidden');
    }

    const identityList = document.getElementById('identity-list');
    identityList.innerHTML = "";
    identities.forEach(identity => {
        identityList.innerHTML += `<li>${identity}</li>`;
    });

    // Reset any old active ticking count intervals before spinning up the new count loop
    clearInterval(countdownInterval);
    
    let timeLeft = countdownTime;
    const countdownElement = document.getElementById('countdown');
    
    // Bring back all visual components for the timer
    document.getElementById('identity-list').classList.remove('hidden');
    document.getElementById('timer-text').classList.remove('hidden');
    document.getElementById('hidden-message').classList.add('hidden');
    countdownElement.innerText = timeLeft; 

    countdownInterval = setInterval(() => {
        timeLeft--;
        countdownElement.innerText = timeLeft;
        
        if (timeLeft <= 0) {
            clearInterval(countdownInterval);
            hideIdentitiesUI();
        }
    }, 1000);
}

function hideIdentitiesUI() {
    document.getElementById('identity-list').classList.add('hidden');
    document.getElementById('timer-text').classList.add('hidden');
    document.getElementById('hidden-message').classList.remove('hidden');
}

// --- STEP 4: HOST GAME CONTROLS PANEL ---
document.getElementById('reshow-btn').addEventListener('click', () => {
    if (!isHost) return;
    
    // Crucial Change: Setting the room state to something else briefly allows us to toggle 
    // the "playing" state back on, resetting the synchronized timer globally for everyone.
    update(ref(db, `lobbies/${myLobby}`), { state: "resetting_timer" }).then(() => {
        update(ref(db, `lobbies/${myLobby}`), { state: "playing" });
    });
});

document.getElementById('quit-btn').addEventListener('click', () => {
    if (!isHost) return;
    if (confirm("Are you sure you want to end the game and completely delete this lobby?")) {
        clearInterval(countdownInterval);
        remove(ref(db, `lobbies/${myLobby}`));
    }
});

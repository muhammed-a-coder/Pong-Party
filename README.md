# 🏓 Pong Party

**Two players, four devices, one table.** Your phone is the paddle. Another device is the table. Play from two different rooms.

A real-time duel over the internet with no game server of ours: the party leader's device runs the match and the rest of the party rides on WebRTC data channels.

---

## ⚡ Quick Start

Open the live page on the device that will be the table, press **Create party**, and read out the four-letter code. Then, on the other three devices, press **Join party** and type the code.

1. **One device per job.** Every device picks one of four slots: Player 1 table, Player 1 paddle, Player 2 table, Player 2 paddle.
2. **The party manager presses Play** once all four slots are filled.
3. **Hold the paddle phone like a paddle** and press **Centre paddle** with it in a comfortable position. Tilt to swing.
4. First to **7** wins.

## 🧭 What It Does

- **Parties.** Creating a party opens a room with a short code; joining takes the code. Up to four devices share a party, one per slot.
- **Two kinds of device.** A *table* device draws the court, both paddles and the scoreboard, oriented for its own player: your paddle is always at the bottom, your opponent at the top, whichever side you are. A *paddle* device becomes the controller.
- **Motion control.** Tilting the phone moves your paddle. There is a **Centre paddle** button because every grip is different, and a **Flip** button in case your phone's axes feel backwards.
- **The match.** Ball speed climbs with every rally, spin comes from where you hit the ball and how fast the paddle was moving, and the score sits in the corner of each table device.
- **No accounts, no server.** The party leader's browser runs the simulation at 60 frames a second and broadcasts the state about 30 times a second to the other devices.

## 🛠️ Built With

- Plain HTML, CSS and JavaScript. Canvas for the court, WebAudio for the blips, no framework.
- [PeerJS](https://peerjs.com/) for WebRTC: the free public PeerJS broker handles the handshake, then the game data travels directly between devices.
- Google Fonts: Chakra Petch and IBM Plex Mono.
- Hosted on GitHub Pages.

## 📝 Notes

### How the realtime actually works, and what it costs

GitHub Pages is static, so it cannot relay anything. This project does not pretend otherwise:

- **The party leader is the host.** Their browser opens a PeerJS peer with an id derived from the party code, and every other device connects to it. The host runs the physics and broadcasts snapshots.
- **The signalling goes through the free public PeerJS broker** (`0.peerjs.com`). It is best-effort, shared by everyone using PeerJS, and could be slow or unavailable at any time. If it is down, parties cannot form.
- **The game data is peer to peer.** Once connected, the broker is out of the loop.
- **NAT traversal uses public STUN servers and a free TURN relay** (Open Relay). Some networks, especially locked-down corporate or mobile carrier NATs, will still refuse a direct connection. TURN is a free shared relay and may be rate limited.
- **The host is a single point of failure.** If the party leader closes the tab, the match ends.
- **No matchmaking, no persistence.** Parties exist only while the host's tab is open, and nothing is stored anywhere.

If you want this to be dependable rather than a demo, the next step is a small always-on relay of your own (a WebSocket server on Fly.io, Railway or a VPS), not more client code.

### Motion control

- **Portrait table:** the paddle slides left and right, so the phone's wrist roll (`gamma`) drives it.
- **Landscape table:** the paddle slides up and down, so the phone's pitch (`beta`) drives it.
- **Calibration:** press **Centre paddle** while holding the phone the way you will play. That position becomes the middle of the range. The full court is about 30 degrees of tilt either way.
- **iOS** asks for motion permission the first time. If it is refused, or on a laptop, **drag the rail** instead: the same paddle, moved by touch.

## 📄 License

MIT License with Attribution — Copyright (c) 2026 Muhammed Azzouz Ali

**Author:** [Muhammed Azzouz Ali](https://github.com/muhammed-a-coder)

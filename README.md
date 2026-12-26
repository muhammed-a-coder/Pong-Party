# 🏓 Pong Party

**Two players, three or four devices, one table.** Your phone is the paddle. Another device is the table. Play from two different rooms.

A real-time duel over the internet with no game server of ours: the party leader's device runs the match and the rest of the party follows over a public MQTT relay.

---

## ⚡ Quick Start

Pick the setup on the home screen, press **Create party**, and read out the four-letter code. Then, on the other devices, press **Join party** and type the code.

1. **Three devices** (the usual case): one shared table, one paddle each. **Four devices**: a table each, so both players see the court the right way up on their own screen.
2. **One device per slot.** Every device picks one of the slots: in a three-device party that is the shared table, Player 1 paddle, Player 2 paddle.
3. **The party manager presses Play** once every slot is filled.
4. **Hold the paddle phone like a paddle** and press **Centre paddle** with it in a comfortable position. Tilt to swing.
5. First to **7** wins.

## 🧭 What It Does

- **Parties.** Creating a party opens a room with a short code; joining takes the code. Up to four devices share a party, one per slot.
- **Three devices or four.** A three-device party is one shared table plus a paddle in each player's hand: the table draws both paddles and both scores, portrait, and the court never flips because one screen is serving both players. A four-device party gives each player their own table, oriented so your own paddle is always at the bottom.
- **Two kinds of device.** A *table* device draws the court, both paddles and the scoreboard. A *paddle* device becomes the controller.
- **Motion control.** Tilting the phone moves your paddle. There is a **Centre paddle** button because every grip is different, and a **Flip** button in case your phone's axes feel backwards.
- **The match.** Ball speed climbs with every rally, spin comes from where you hit the ball and how fast the paddle was moving, and the score sits in the corner of each table device.
- **No accounts, no server.** The party leader's browser runs the simulation at 60 frames a second and broadcasts the state about 30 times a second to the other devices.

## 🛠️ Built With

- Plain HTML, CSS and JavaScript. Canvas for the court, WebAudio for the blips, no framework.
- [MQTT.js](https://github.com/mqttjs/MQTT.js) over WebSocket to a free public MQTT broker, which relays the party traffic.
- Google Fonts: Chakra Petch and IBM Plex Mono.
- Hosted on GitHub Pages.

## 📝 Notes

### How the realtime actually works, and what it costs

GitHub Pages is static, so it cannot relay anything. This project does not pretend otherwise:

- **The party leader is the host.** Their browser runs the physics and broadcasts snapshots about 30 times a second. Every other device only renders.
- **The relay is a public MQTT broker over WebSocket** (`wss://broker.emqx.io:8084/mqtt`, no account, no key). Each party gets two topics: devices publish to `/to`, the host broadcasts on `/from`.
- **It is a shared public broker**, so it is best-effort: it can be slow, rate limited or briefly down, and the party stops if it does. There is no uptime promise anywhere in this chain.
- **The party code is the only secret.** Anyone who guesses it could subscribe to the topics. Four characters is fine for a game between friends, not for anything private.
- **The host is a single point of failure.** If the party leader closes the tab, the match ends.
- **Expect tens of milliseconds of extra lag** on paddle movement compared with a local game, because every input crosses the broker twice.
- **No matchmaking, no persistence.** Nothing is stored, and parties exist only while the host's tab is open.

If you want this dependable rather than a demo, the fix is your own small relay (a WebSocket server on Fly.io, Railway or a VPS) plus a real presence model, not more client code.

### Motion control

- **Portrait table:** the paddle slides left and right, so the phone's wrist roll (`gamma`) drives it.
- **Landscape table:** the paddle slides up and down, so the phone's pitch (`beta`) drives it.
- **Calibration:** press **Centre paddle** while holding the phone the way you will play. That position becomes the middle of the range. The full court is about 30 degrees of tilt either way.
- **iOS** asks for motion permission the first time. If it is refused, or on a laptop, **drag the rail** instead: the same paddle, moved by touch.

## 📄 License

MIT License with Attribution — Copyright (c) 2026 Muhammed Azzouz Ali

**Author:** [Muhammed Azzouz Ali](https://github.com/muhammed-a-coder)

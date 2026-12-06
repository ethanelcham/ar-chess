# AR Chess progress
- 19:10 started; libs vendored (three 0.160, chess.js 0.13.4, peerjs 1.5.4)
- 19:24 draft pushed to GitHub, Pages enabled
- 19:27 live at https://ethanelcham.github.io/ar-chess/ ; live Playwright test passed (desktop moves, illegal rejected, mobile camera fallback, PeerJS two-context sync)
- Discord + email to Aiden sent
- Next: real chessboard detection, promotion picker (auto-queen now), nicer knight, move animation
- 19:25 v2 started: mode badge, XR anchors, Real board (OpenCV marker) mode
- 19:45 v2: REAL BOARD mode (OpenCV.js vendored, own grid finder lib/boardtrack.js + solvePnP, smoothing, 0.5 s hold, lost hint, 90 deg button, printable checkerboard.png), mode badge, Android no-WebXR explanation with Play Services for AR link, XR anchors (hit-test createAnchor, frame.createAnchor fallback, fixed pose fallback)
- Tests (Edge + fake camera y4m): printed board 486/486 visible-frame detections, 0 false, centre err ~1.6 px, recovers after leaving frame; wooden board 478/486; ~57 fps; XR anchor logic mocked OK; desktop, camera mode, PeerJS online OK; no console errors
- Next: detect a board with pieces on it / partial board, auto-detect White side from square colour, nicer knight, move animation, promotion picker

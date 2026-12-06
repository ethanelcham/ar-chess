# AR Chess

Phone chess in augmented reality. Pass and play on one phone, or online via PeerJS room codes.

Play: https://ethanelcham.github.io/ar-chess/

Modes (badge top right):
- REAL BOARD (any phone, iPhone included): point the camera at a real chessboard or the printable one (checkerboard.png). OpenCV.js (lib/opencv.js, loaded only in this mode) finds the 8x8 grid every 2nd frame, solvePnP gives the pose, and the 3D pieces sit on the real squares. Pose is smoothed, kept 0.5 s when tracking drops, then "Point at the board". The 90 degree button fixes which side is White. The grid finder is lib/boardtrack.js (stock OpenCV.js builds have no findChessboardCorners, so it links square blobs and walks the lattice itself).
- TRUE AR (Android Chrome + Google Play Services for AR): WebXR hit test, tap to place; the board is fixed with an XRAnchor (pose read from the anchor every frame), falling back to a fixed pose in the local space if anchors are unsupported.
- CAMERA MODE: phone tilt only (no position tracking), so it can drift.
- 3D: desktop orbit view.

Debug: add ?debug=1 for window.__ar (tracking log) and window.__xr (XR logic hooks).

## Online play (v3)
Online button > Create game: you get a 5-letter room code and an invite link (host plays White). The friend opens the link or types the code (plays Black).
Free and no sign-up: PeerJS's public broker introduces the two phones, then moves go phone to phone over WebRTC (PeerJS's public TURN relay is the fallback).
Every move is checked by chess.js on both phones and the host acts as referee (turn and legality enforced, forged moves rejected).
Reload, sleep or lose signal and it reconnects to the same room with the game intact (saved in the browser for 24 h). A third person with the code is refused.
Works in True AR, Real board, Camera view and the 3D board.

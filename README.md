# nohandschess

Play on [chess.com](https://www.chess.com) by moving your hand in front of a webcam. It's a Chrome extension.

![One hand pinches and moves a pawn, then a second hand joins with its own cursor and moves a knight](docs/demo.gif)

*The real extension, driven by a simulated hand on a stand-in board.*

## Install

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and choose the `extension` folder.
3. Open a game on chess.com and click the No Hands Chess icon in the toolbar.
4. Click **Allow camera** the first time.

## Play

- Drag the blue box in the preview to wherever your hand is comfortable. It remembers the spot.
- Move your hand inside the blue box in the preview to aim.
- Pinch thumb and index finger to pick up a piece. Open your fingers to drop it.
- If grabs are missed or happen by accident, adjust **Pinch sensitivity**.
- To promote, pinch the piece you want.
- Put both hands in the box to get a second cursor. Either can grab, one piece at a time. Turn it off with **Second hand controller**.
- Either hand works. The active one keeps control, even outside the box, until your other hand moves into the box.
- If the camera loses your hand, the piece goes back.

## Good to know

- Video is processed on your computer and is never saved or sent. See the [privacy policy](PRIVACY.md).
- There is no chess engine and no move advice. You choose every move.
- This is unofficial. Check chess.com's Fair Play rules before using it in rated games.
- If chess.com changes its board, `extension/content.js` is the file to update.

## Develop

`npm test` runs the gesture tests (Node 20+). Hand tracking is [MediaPipe](https://github.com/google-ai-edge/mediapipe), Apache 2.0, bundled in `extension/vendor`.

## License

[MIT](LICENSE). The bundled MediaPipe files in `extension/vendor` keep their own [Apache 2.0 license](extension/vendor/LICENSE).

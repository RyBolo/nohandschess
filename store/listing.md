# Chrome Web Store listing

Copy each part into the matching box in the developer dashboard.

## Store listing tab

**Description**

Play chess on chess.com with your hands. No Hands Chess uses your webcam to follow your hand, so you can pinch a piece, move it across the board and let go to drop it.

HOW IT WORKS
1. Open a game on chess.com and click the No Hands Chess icon.
2. Allow your camera the first time.
3. Move your hand inside the blue box to aim.
4. Pinch your thumb and index finger to pick up a piece. Open your fingers to drop it.

FEATURES
- Use either hand, or both for two cursors
- Drag the control box to wherever your hand is comfortable
- Adjust smoothing, pinch sensitivity and how far you need to move
- If the camera loses your hand, the piece goes back

YOUR VIDEO STAYS WITH YOU
Video is processed on your computer. It is never saved or sent anywhere. Closing the side panel turns the camera off.

GOOD TO KNOW
- You need a webcam.
- There is no chess engine and no move advice. You choose every move.
- Your hands control the board only. Use your mouse for the rest of the page.
- Check Chess.com's Fair Play rules before using it in rated games.

No Hands Chess is an independent, open source project. It is not affiliated with or endorsed by Chess.com.

**Category:** Games (or the closest option offered)
**Language:** English
**Store icon:** `extension/icons/128.png`
**Screenshots:** the three files in `store/screenshots`, in order
**Small promo tile (optional):** `store/promo-small-440x280.png`
**Homepage URL:** https://github.com/RyBolo/nohandschess
**Support URL:** https://github.com/RyBolo/nohandschess/issues

## Privacy tab

**Single purpose**

Lets the user move chess pieces on chess.com with hand gestures seen by their webcam.

**Why each permission is needed**

- **sidePanel:** Shows the camera preview, status and settings beside the chess board. The camera runs only while this panel is open.
- **storage:** Saves the user's settings (slider values, control box position and second hand switch) on their own computer.
- **scripting:** Adds the extension's own content script to a chess.com tab that was already open when the extension was installed, so the user doesn't have to reload their game.
- **Host access to https://www.chess.com/*:** Finds the board and pieces on the page and sends the mouse input that makes the user's move. No other site is accessed.

**Remote code:** No. All code, including the MediaPipe hand tracking files, is inside the package.

**Data usage**

Nothing is sent off the user's computer. Google's rules cover data that is only handled locally too, so read the wording of each box. The closest match is **Website content**, because the extension reads piece positions on the page. Then tick the certifications if you agree with them: data is not sold, not used for unrelated purposes, and not used for credit decisions.

**Privacy policy URL**

https://github.com/RyBolo/nohandschess/blob/main/PRIVACY.md (works only once the repo is public)

## Note for reviewers (if there is a box for test instructions)

No login is needed. Open https://www.chess.com/play/computer, start a game against a bot, click the extension icon and allow the camera. Hold one hand about 50 cm from the webcam inside the blue box, pinch over a piece, move, then open your fingers.

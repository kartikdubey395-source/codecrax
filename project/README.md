# Project Context & Living README

> Maintained automatically by the **README Manager (Cheap Model)** after every significant orchestrator action so any AI model joining mid-flight has complete, verified context.

## Goal
make me a dino running game

**Pipeline Status:** `ready_for_review`  
**Last Verification:** 7 passed / 0 failed  
**Last Updated:** 2026-11-29T08:53:57.906Z

## Current Architecture
- **frontend**: Web Dashboard (HTML/JS)
- **backend**: Node.js (ESM)
- **database**: In-Memory Store (Demo)

## Current Directory Structure
```
- index.html
- package.json
- PROJECT_STATE.json
- README.md
- src/audio.js
- src/config.js
- src/engine.js
- src/game.js
- src/renderer.js
- src/state.js
- style.css
- tests/engine.test.js
- tests/smoke.test.js
- tests/state.test.js
```

## Currently Being Worked On
- _No active task_

## What Has Been Completed
- [x] Design core state machine, physics/logic engine, and unit tests for: make me a dino running game
- [x] Build polished interactive index.html UI/canvas, progressive difficulty/objects, and localStorage persistence (no backend server needed) for: make me a dino running game
- [x] Verify contract consistency between index.html and src/ modules plus edge-case tests for: make me a dino running game
- [x] Developer feedback: Build a complete playable Dino Run endless runner game from scratch.

Goal

Create a polished browser-based endless runner inspired by the simple mechanics of the Chrome Dino game.

The player controls a dinosaur running automatically from left to right. Obstacles approach from the right, and the player must jump over them. The game gets progressively faster and harder.

Technology

Use:

* HTML5
* CSS3
* Vanilla JavaScript
* HTML5 Canvas for gameplay
* No frameworks
* No external game engine
* No external assets that require downloading

Create a clean project structure:

dino-run/
├── index.html
├── style.css
├── game.js
├── README.md
└── assets/

Core gameplay

Implement:

1. Dinosaur automatically runs.
2. Player presses Space or ArrowUp to jump.
3. Dinosaur must have gravity and realistic jump physics.
4. Dinosaur cannot double-jump unless explicitly enabled.
5. Obstacles continuously spawn from the right.
6. Dinosaur collision with an obstacle ends the game.
7. Player can press R or click Restart to restart.
8. Score continuously increases while playing.
9. Display a high score.
10. Game speed gradually increases.
11. Obstacle spawn frequency increases with difficulty.
12. Game should continue indefinitely until the player crashes.

Game states

Implement:

READY
  ↓
PLAYING
  ↓
GAME OVER
  ↓
RESTART
  ↓
PLAYING

The game should start only after the user presses Space/clicks Start.

Dinosaur

Create the dinosaur using Canvas drawing or simple generated shapes.

It should have:

* Body
* Head
* Eye
* Legs
* Tail
* Running animation

Use two alternating running frames so the legs visually move while running.

During jumping, use an appropriate jumping pose.

Obstacles

Create multiple obstacle types:

* Small cactus
* Large cactus
* Double cactus
* Random cactus combinations

Each obstacle should have different width/height.

Spawn obstacles using randomized but fair intervals.

Never create an impossible obstacle pattern.

Physics

Use a proper game loop based on:

requestAnimationFrame()

Implement:

velocityY
gravity
jumpForce
groundY

Example logic:

velocityY += gravity;
dinoY += velocityY;

Prevent the dinosaur from falling through the ground.

Collision detection

Implement reliable rectangle-based collision detection.

Use the dinosaur’s actual bounding box and obstacle bounding boxes.

Avoid making the collision box unnecessarily large.

Difficulty

Start at a comfortable speed.

Gradually increase:

gameSpeed
obstacle frequency
obstacle variety

Do not increase difficulty so quickly that the game becomes impossible.

Visual design

Use a clean minimalist style.

Include:

* Light background
* Ground line
* Clouds
* Small environmental details
* Pixel-inspired dinosaur
* Pixel-inspired cactus
* Smooth animation

Add subtle parallax movement to clouds/background elements.

Include a responsive layout so the game works on desktop and mobile.

UI

Display:

DINO RUN
SCORE: 00000
HI: 00000

On the start screen:

DINO RUN
Press SPACE to Start

On game over:

GAME OVER
Score: 00125
High Score: 00342
Press R to Restart

Also provide clickable Start/Restart buttons for users who don’t use the keyboard.

Controls

Support:

SPACE       Jump / Start
ARROW UP    Jump
R           Restart
Mouse Click Start/Restart
Touch       Jump on mobile

Prevent browser scrolling when Space or ArrowUp is used during gameplay.

Audio

Add optional simple generated sound effects using the Web Audio API:

* Jump sound
* Collision sound
* Start sound

Do not require external audio files.

Include a mute button.

High score

Store the highest score using:

localStorage

The high score should persist after refreshing the browser.

Code quality

Keep the code modular.

Use functions/classes such as:

initGame()
startGame()
updateGame()
drawGame()
spawnObstacle()
updateObstacles()
checkCollision()
jump()
gameOver()
restartGame()
updateScore()
increaseDifficulty()

Separate game logic from rendering where practical.

Add comments explaining important physics and collision logic.

Avoid unnecessary dependencies.

Do not use placeholder functionality.

Important requirement: actual working game

Do not just create a visual mockup.

The final result must be fully playable.

Before declaring the project complete:

1. Start the game.
2. Verify jumping works.
3. Verify gravity works.
4. Verify obstacles spawn.
5. Verify collisions work.
6. Verify game-over state works.
7. Verify restart works.
8. Verify score increases.
9. Verify high score persistence.
10. Verify difficulty progression.
11. Verify keyboard controls.
12. Verify mobile/touch controls.
13. Fix any discovered bugs.

README

Create a README explaining:

* How to run the game
* Controls
* Game mechanics
* Project structure
* Physics implementation
* Collision system
* Difficulty system
* How high scores are stored

At the end, provide a short summary of:

* Files created
* Features implemented
* Tests performed
* Any known limitations

## What Failed & Why
- **Verify contract consistency between index.html and src/ modules plus edge-case tests for: make me a dino running game** (Gemini 3 Flash): HALLUCINATION DETECTED: Model claimed "completed" (6 passed), but real npm test failed (2/7 failed: GameStateManager: transitions correctly, GameStateManager: score updates) _[Hallucination Override]_
- **Developer feedback: Build a complete playable Dino Run endless runner game from scratch.

Goal

Create a polished browser-based endless runner inspired by the simple mechanics of the Chrome Dino game.

The player controls a dinosaur running automatically from left to right. Obstacles approach from the right, and the player must jump over them. The game gets progressively faster and harder.

Technology

Use:

* HTML5
* CSS3
* Vanilla JavaScript
* HTML5 Canvas for gameplay
* No frameworks
* No external game engine
* No external assets that require downloading

Create a clean project structure:

dino-run/
├── index.html
├── style.css
├── game.js
├── README.md
└── assets/

Core gameplay

Implement:

1. Dinosaur automatically runs.
2. Player presses Space or ArrowUp to jump.
3. Dinosaur must have gravity and realistic jump physics.
4. Dinosaur cannot double-jump unless explicitly enabled.
5. Obstacles continuously spawn from the right.
6. Dinosaur collision with an obstacle ends the game.
7. Player can press R or click Restart to restart.
8. Score continuously increases while playing.
9. Display a high score.
10. Game speed gradually increases.
11. Obstacle spawn frequency increases with difficulty.
12. Game should continue indefinitely until the player crashes.

Game states

Implement:

READY
  ↓
PLAYING
  ↓
GAME OVER
  ↓
RESTART
  ↓
PLAYING

The game should start only after the user presses Space/clicks Start.

Dinosaur

Create the dinosaur using Canvas drawing or simple generated shapes.

It should have:

* Body
* Head
* Eye
* Legs
* Tail
* Running animation

Use two alternating running frames so the legs visually move while running.

During jumping, use an appropriate jumping pose.

Obstacles

Create multiple obstacle types:

* Small cactus
* Large cactus
* Double cactus
* Random cactus combinations

Each obstacle should have different width/height.

Spawn obstacles using randomized but fair intervals.

Never create an impossible obstacle pattern.

Physics

Use a proper game loop based on:

requestAnimationFrame()

Implement:

velocityY
gravity
jumpForce
groundY

Example logic:

velocityY += gravity;
dinoY += velocityY;

Prevent the dinosaur from falling through the ground.

Collision detection

Implement reliable rectangle-based collision detection.

Use the dinosaur’s actual bounding box and obstacle bounding boxes.

Avoid making the collision box unnecessarily large.

Difficulty

Start at a comfortable speed.

Gradually increase:

gameSpeed
obstacle frequency
obstacle variety

Do not increase difficulty so quickly that the game becomes impossible.

Visual design

Use a clean minimalist style.

Include:

* Light background
* Ground line
* Clouds
* Small environmental details
* Pixel-inspired dinosaur
* Pixel-inspired cactus
* Smooth animation

Add subtle parallax movement to clouds/background elements.

Include a responsive layout so the game works on desktop and mobile.

UI

Display:

DINO RUN
SCORE: 00000
HI: 00000

On the start screen:

DINO RUN
Press SPACE to Start

On game over:

GAME OVER
Score: 00125
High Score: 00342
Press R to Restart

Also provide clickable Start/Restart buttons for users who don’t use the keyboard.

Controls

Support:

SPACE       Jump / Start
ARROW UP    Jump
R           Restart
Mouse Click Start/Restart
Touch       Jump on mobile

Prevent browser scrolling when Space or ArrowUp is used during gameplay.

Audio

Add optional simple generated sound effects using the Web Audio API:

* Jump sound
* Collision sound
* Start sound

Do not require external audio files.

Include a mute button.

High score

Store the highest score using:

localStorage

The high score should persist after refreshing the browser.

Code quality

Keep the code modular.

Use functions/classes such as:

initGame()
startGame()
updateGame()
drawGame()
spawnObstacle()
updateObstacles()
checkCollision()
jump()
gameOver()
restartGame()
updateScore()
increaseDifficulty()

Separate game logic from rendering where practical.

Add comments explaining important physics and collision logic.

Avoid unnecessary dependencies.

Do not use placeholder functionality.

Important requirement: actual working game

Do not just create a visual mockup.

The final result must be fully playable.

Before declaring the project complete:

1. Start the game.
2. Verify jumping works.
3. Verify gravity works.
4. Verify obstacles spawn.
5. Verify collisions work.
6. Verify game-over state works.
7. Verify restart works.
8. Verify score increases.
9. Verify high score persistence.
10. Verify difficulty progression.
11. Verify keyboard controls.
12. Verify mobile/touch controls.
13. Fix any discovered bugs.

README

Create a README explaining:

* How to run the game
* Controls
* Game mechanics
* Project structure
* Physics implementation
* Collision system
* Difficulty system
* How high scores are stored

At the end, provide a short summary of:

* Files created
* Features implemented
* Tests performed
* Any known limitations** (Gemini 3 Flash): HALLUCINATION DETECTED: Model claimed "completed" (5 passed), but real npm test failed (2/7 failed: GameStateManager: transitions correctly, GameStateManager: score updates) _[Hallucination Override]_

## Escalations
- _None_

## What Should Happen Next
- _All planned tasks completed_

## Important Decisions
- app-001 resolved & verified by Gemini 3 Flash (5/5 tests passing)
- app-002 resolved & verified by Gemini 3 Flash (5/5 tests passing)
- app-003 resolved & verified by Gemini 3 Flash (7/7 tests passing)
- rev-001 resolved & verified by Gemini 3 Flash (7/7 tests passing)

## Constraints & Rules
- Do not split models into separate repositories — use shared /project workspace only
- All authentication and security endpoints require automated tests
- Never trust model self-reported success without running real verification checks

## Latest Orchestrator Event
- Execution complete — awaiting final developer verification


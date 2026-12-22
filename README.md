# Swipe Live

**Offline classroom card-swiping quiz app** designed for teachers with little or no internet connection. Turn on your phone hotspot (e.g., Pixel 8 Pro), open **Swipe Live** on your Mac, project the **Projector View** onto your TV, and students join by scanning the QR code — zero internet, zero accounts, zero installs on student devices.

## Key Features

- **4 Classroom Modes**
  - **Everybody Mode:** Pass around 1 shared iPad/phone. The Projector shows the question while the device prompts `"Pass to [Student Name]"` with an **"I'm Ready to Start"** screen after `X` cards.
  - **Group Mode:** Up to 10 colored teams (1 device per team). Pre-game **Group Lineup** screen lets students sit together. Projector displays live growing & shrinking colored team bars. Supports sequential looping OR choosing any student in the group.
  - **Fast Mode:** 5–10 devices join by name and answer the same questions in randomized order with timers for quick formative assessment.
  - **Parallel Mode (Host-Led):** Everyone sees the same question together; you control when to reveal the answer and move to the next card from your Mac.
- **Dual-Screen Present Mode (Mac):** Keep your control console, live scores, room lock, kick/rename controls, and next-question preview on your Mac while the TV shows only what students should see.
- **Always-Timed Gameplay:** Choose **Per-Question** or **Whole-Session** timer (always visible on player devices). Timed-out cards score `0`.
- **4-Direction Card Swipes (All Configurable):**
  - **Right = True**, **Left = False**
  - **Up = Pass Once** (moves card to the very end, allowed once only, reduced revisit score %)
  - **Down = Trash / Give Up** (configurable score/penalty)
  - Optional **Speed / Earliest Bonus**
- **Dramatic Race-List Reveal + Auto CSV Download:** Animated reordering list from last place to 1st with drumroll, fanfare SFX, and confetti—plus automatic **Summary CSV** and **Detailed CSV** downloads.
- **Simple `.txt` & `.csv` Templates:** Download templates for Questions and Players/Groups directly from the Host Console. Paste plain student names to randomize into 2–10 groups instantly.
- **Minimalist Skeuomorphic Card Deck Theme:** Customize only **Game Name**, **Light / Dark table**, and **6 Color Accents**. Built-in offline sound effects (no MP3 downloads).
- **Solo Practice Mode:** Play any saved deck directly on your Mac with no hotspot needed.

## How to Get the Mac App (`.dmg`) — No Coding Needed

1. Push/open this repository on GitHub.
2. Click the **Actions** tab → select **Build Mac App (.dmg)** → open the latest green run.
3. Download **`Swipe-Live-macOS-DMG`**, unzip it, and drag **Swipe Live** into your **Applications** folder.
4. On first launch on macOS (unsigned build): right-click **Swipe Live** → **Open** → **Open**. Allow incoming local network connections if macOS asks so student devices on your hotspot can connect.

## Simple `.txt` Template Formats

**Questions (`questions_template.txt`)**
```text
Water boils at 100 degrees Celsius. = T
The Great Wall is visible from Mars. = F
Hard bonus question = T +15 -5
```

**Players / Groups (`players_template.txt`)**
```text
# Team Red
Ana
Ben
Carla

# Team Blue
Diego
Elena
Felix
```

## Developer / Local Testing

```bash
npm install
npm run server   # Runs local web server on http://localhost:3000
npm start        # Launches Electron Mac desktop app
```

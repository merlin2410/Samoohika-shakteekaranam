# സമുദായ ശക്തീകരണവർഷം - 2026 | സമ്പൂർണ്ണ ക്വിസ് വെബ് ആപ്പ് (v2)

All 11 chapter quizzes (**578 Malayalam MCQs** covering Chapters 3–10) decoupled into static JSON files inside `data/`, ready to host directly on **GitHub Pages** or **Netlify** with zero backend.

## Included Quiz Files (`data/`)

| File | Chapter | Questions |
| :--- | :--- | ---: |
| `chapters.json` | App manifest & chapter index | — |
| `chapter3.json` | അധ്യായം 3: സമുദായം എന്ന ആശയം | 57 |
| `chapter4.json` | അധ്യായം 4: സമുദായബോധം വളർത്താനുള്ള മാർഗങ്ങൾ | 52 |
| `chapter5-part1.json` | അധ്യായം 5 (ഭാഗം 1): സമുദായചരിത്രം | 53 |
| `chapter5-part2.json` | അധ്യായം 5 (ഭാഗം 2): സമുദായചരിത്രം | 61 |
| `chapter5-overview.json` | അധ്യായം 5: സമുദായചരിത്രം (സംഗ്രഹ ക്വിസ്) | 31 |
| `chapter6.json` | അധ്യായം 6: വെല്ലുവിളികൾ | 68 |
| `chapter7-part1.json` | അധ്യായം 7 (ഭാഗം 1): കർമ്മപദ്ധതികൾ | 50 |
| `chapter7-part2.json` | അധ്യായം 7 (ഭാഗം 2): കർമ്മപദ്ധതികളും ത്വരിതലക്ഷ്യങ്ങളും | 51 |
| `chapter8.json` | അധ്യായം 8: ക്രമീകരണങ്ങൾ | 54 |
| `chapter9.json` | അധ്യായം 9: സമുദായ ശക്തീകരണ സംവിധാനങ്ങൾ | 51 |
| `chapter10.json` | അധ്യായം 10: സമുദായ ശക്തീകരണ മാതൃകകൾ | 50 |

## Deploying Directly to GitHub Pages (Even from a Phone)

1. Unzip `community-quiz-app-v2.zip` in your phone's **Files** app.
2. Create a new public repository on [github.com/new](https://github.com/new) (check **Add a README file** so `main` is initialized).
3. Switch your mobile browser to **Desktop Site** mode:
   * Upload `index.html`, `styles.css`, and `app.js` to the repo root via **Add file → Upload files**.
   * Click **Add file → Create new file**, type `data/chapters.json` to create the `data/` folder (or open the repo in **GitHub Codespaces** / `github.dev` to drag the whole `data/` folder in at once), then upload all `.json` files into `data/`.
4. Go to repo **Settings → Pages → Build and deployment → Deploy from a branch → `main` / `/ (root)` → Save**.
5. Share your live link—or deep-link straight to any chapter, e.g.:
   `https://<username>.github.io/<repo-name>/?chapter=chapter-6`

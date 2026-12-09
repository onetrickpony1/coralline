# Coralline

<img src='ui/icon.svg' width='128' height='128' align='right' alt='Coralline icon'/>

Coralline opens a saved [JASP](https://jasp-stats.org) file and turns every results table in it into an APA 7 table, and every plot into an APA 7 figure. Click **Copy APA table** or **Copy APA figure** and paste into Word or Google Docs. The tables are drawn by JASP's own code, so they show the same values JASP does. With JASP installed on the same computer, the plots are redrawn in APA style from your data and checked against JASP's results (Linux, Windows and Mac; see **Which JASP version** below). Your JASP file is only read, never changed.

## Install

**Windows** (10 or 11): download [install.cmd](https://github.com/onetrickpony1/coralline/releases/latest/download/install.cmd) and double-click it. Windows warns about apps from small developers that few people have downloaded yet: choose **Run** (or **More info**, then **Run anyway**). Run it again whenever you want to update.

**Mac:** download [coralline-install-mac.zip](https://github.com/onetrickpony1/coralline/releases/latest/download/coralline-install-mac.zip), open it, then right-click **install.command** and choose **Open** (a double-click is blocked the first time for apps from outside the App Store). On macOS 15 or newer that is blocked too: after the warning, open **System Settings › Privacy & Security** and click **Open Anyway** next to install.command. Run it again to update.

**Linux**, or from Terminal on a Mac: paste this line and press Return. Run it again to update.

```sh
curl -LsSf https://raw.githubusercontent.com/onetrickpony1/coralline/main/install.sh | sh
```

Or, on Windows, from PowerShell:

```powershell
powershell -ExecutionPolicy ByPass -c "irm https://raw.githubusercontent.com/onetrickpony1/coralline/main/install.ps1 | iex"
```

- Windows: Coralline goes in `%LOCALAPPDATA%\Programs\coralline`, with a Start menu entry. To open a `.jasp` file in it, right-click the file and choose **Open with › Coralline** (a double-click still opens JASP).
- Linux: Coralline goes in `~/.local/share/coralline`, with an app menu entry and the `coralline` command in `~/.local/bin`. Your file manager offers it under **Open With** for `.jasp` files. It needs WebKitGTK 4.1 (`libwebkit2gtk-4.1-0` on Debian and Ubuntu, `webkit2gtk4.1` on Fedora, `webkit2gtk-4.1` on Arch); the installer tells you if it's missing.
- macOS: Coralline goes in `~/.local/share/coralline`, with the `coralline` command in `~/.local/bin` and a **Coralline** app in the Applications folder of your home folder (`~/Applications`). Open it from there, Launchpad or Spotlight. To open a `.jasp` file in it, right-click the file in Finder and choose **Open With › Coralline**, or drop it on the window or the Dock icon.

**Uninstall**

- Windows: **Settings › Apps**, Coralline, **Uninstall**. Or from PowerShell:

  ```powershell
  powershell -ExecutionPolicy ByPass -c "& ([scriptblock]::Create((irm https://raw.githubusercontent.com/onetrickpony1/coralline/main/install.ps1))) -Uninstall"
  ```

- Linux and Mac:

  ```sh
  curl -LsSf https://raw.githubusercontent.com/onetrickpony1/coralline/main/install.sh | sh -s -- --uninstall
  ```

This removes Coralline and your Coralline settings (theme, recent files). To remove it by hand instead, delete:

- Windows: `%LOCALAPPDATA%\Programs\coralline` (the program), `Coralline.lnk` in the Start menu's Programs folder (`%APPDATA%\Microsoft\Windows\Start Menu\Programs`) and in the taskbar pins if you pinned it, `%LOCALAPPDATA%\coralline` (theme icons and figure work files), `%LOCALAPPDATA%\io.github.onetrickpony1.coralline` (settings), the `...\Programs\coralline` entry in your user PATH, the registry keys `HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\Coralline`, `HKCU\Software\Classes\Coralline.jasp` and `HKCU\Software\Classes\Applications\coralline.exe`, the `Coralline.jasp` value in `HKCU\Software\Classes\.jasp\OpenWithProgids`, and your folders in `%ProgramData%\coralline-tmp` (R's temporary files, only when your user folder's name has a space and the drive has no short names).
- Linux: `~/.local/share/coralline` (the program and its icons), `~/.local/bin/coralline`, `~/.local/share/applications/coralline.desktop` and `coralline-blue`, `-dark`, `-pink` and `-green.desktop`, `~/.local/share/mime/packages/coralline.xml` (the `.jasp` file type; run `update-mime-database ~/.local/share/mime` after removing it), `~/.local/share/io.github.onetrickpony1.coralline` (settings) and `~/.cache/coralline` (figure work files).
- macOS: `~/Applications/Coralline.app`, `~/.local/share/coralline`, `~/.local/bin/coralline`, `~/.cache/coralline`, and the `io.github.onetrickpony1.coralline` and `coralline` folders in `~/Library/Application Support`, `~/Library/Caches` and `~/Library/WebKit` (settings).

**Which JASP version**

- **Tables:** Coralline reads `.jasp` files saved by JASP 0.97 or newer. It's tested with files from JASP 0.97, 0.97.1, 0.98 and 0.98.1. Files from JASP 0.95 and 0.96 are read too, but fewer of them have been tried. Older files may work but aren't tested. You don't need JASP installed to copy tables.
- **Figures** (plots as APA figures): you need JASP installed on the same computer. Coralline reruns your analyses in that JASP to redraw the plots.
  - Linux: JASP from [Flathub](https://flathub.org/apps/org.jaspstats.JASP), tested with 0.98.1 and 0.99.0.
  - Windows: JASP 0.98.8 or later, installed with its installer (the .msi), or unpacked from the zip into a folder in Program Files whose name starts with JASP (such as `C:\Program Files\JASP`). Older versions keep their R packages in a way Coralline can't use. JASP from the Microsoft Store (or its .msix) works only if Windows lets other programs run its R; Coralline tells you if it doesn't.
  - Mac: JASP 0.99.0 or later, the version figures were tested with, in Applications (or anywhere Spotlight finds it).
  - Without JASP you get the tables only, and Coralline says how many plots your file has and why they weren't redrawn.

## Before you use it

Coralline is a formatting helper. It saves you the fiddly work of making JASP's tables look the way APA 7 asks. It doesn't do your statistics or your thinking for you.

**What it does**

- Takes the tables JASP has already made and lays them out in APA 7 style: the lines, the rounding, the italics, the "Table 1" above and the *Note.* below, with your sample size.
- With JASP installed on the same computer, does the same for your plots: each is redrawn in APA style (clear colours, panel letters, no gridlines) and becomes a "Figure 1" with a title and a note.
- Keeps your results as they are. The numbers are JASP's own, only rounded the APA way. Your JASP file is never changed.
- Shows you every change it made, so you can check it.
- Highlights the few things it can't know, like what a variable called "drp" measures, and tells you what to write. Click a to-do above a table or figure to see what it asks for and where it is.
- Gives each table and figure an APA title that says what it shows, built from the analysis and its variables: "Analysis of Variance of Attractiveness by Face Type and Alcohol" instead of JASP's "ANOVA - Attractiveness", "Mean Heart Rate by Group and Gender" instead of headings joined by colons (such as "Descriptives: Descriptives Plots"). A title is left plain only when it was built from the analysis's own settings and every name in it is a plain word; any other suggested title is highlighted for you to check, and so is a title that is the same as another table's or figure's. Variable names that are codes ("ablat", "q1_tot"), abbreviations the note can't write out and a title still holding a colon (for example from JASP in another language) get a to-do.
- Tells you calmly when JASP left a table empty or couldn't compute it. That isn't a mistake in Coralline, so it isn't shown in red. Red is kept for real problems.
- Works on your own computer. Your file isn't uploaded anywhere.
- Installs and removes cleanly. The installer checks that the download is the real release and stops if it isn't. You can open a `.jasp` file in it with **Open With**, on a Mac it is an app in your Applications folder, and **Uninstall** above removes everything it wrote.

**What it doesn't do**

- It doesn't check your analysis. If you picked the wrong test or your data has a mistake, you'll get a neat table with the wrong results in it.
- It doesn't explain your results or write them up. It won't tell you what a result means or whether it matters.
- It doesn't pick which tables belong in your report. That's your choice.
- Graphs and plots need JASP on the same computer, in a version listed under **Which JASP version** above. Without it you get tables only, and Coralline tells you how many plots your file has.
- It doesn't redraw every plot. Analyses that draw at random (machine learning, bootstrapping, MCMC, forecasts) aren't rerun: you get JASP's own picture inside the APA number, title and note. The same happens when a rerun doesn't match JASP's numbers, and the figure says why.
- For mixed models, *N* is the number of participants (or schools, children and so on), with the number of observations in brackets: *N* = 130 participants (260 observations). With more than one grouping factor it can't work out *N* from the data, so add it yourself.
- It only sees what you've saved in JASP. Save in JASP first, or your newest results won't be there.
- It doesn't know your course's own rules. If your tutor or marking guide asks for something different from APA 7, do what they say.
- It can't promise a perfect table or figure every time. Look over every one before you hand your work in. It's still your work.

If you aren't sure whether tools like this are allowed on your course, ask your tutor. Coralline is made by one person. It isn't made by the JASP team or by the APA.

![Coralline in the light theme with JASP's Big Five Personality Traits example open, showing Table 1 as an APA correlation matrix titled "Correlations Among the Study Variables", highlighted with a to-do to check the suggested title: the five traits numbered down the side and by number across the top, dashes on the diagonal, each correlation with its significance stars over its 95% confidence interval in square brackets, and a note giving N and explaining the brackets and the stars, and the file's tables and figures listed on the left with their to-do marks](docs/screenshot.png)

![The Heart Rate example in the light theme: a means plot of heart rate for the control and runners groups, one line for female and one for male participants, redrawn as APA Figure 2 titled "Mean Heart Rate by Group and Gender", with its note and nothing left to add; the list on the left shows the tables' APA titles, such as "Analysis of Variance of Heart Rate by Gender and Group"](docs/screenshot-figures.png)

![The Pain Thresholds example in the dark theme: a means plot of pain tolerance for dark blond, dark brunette, light blond and light brunette hair, redrawn as APA Figure 1 titled "Mean Pain Tolerance by Hair Color", with its note and nothing left to add](docs/screenshot-figures-dark.png)

## Features

- **APA 7 layout:** "Table N" in bold, an italic title in title case, horizontal rules only, a *Note.* under the table.
- **APA numbers:** 2 decimals, 3 for *p* values, no leading zero for statistics that can't exceed 1, commas in thousands, whole-number *df* where the *df* is whole.
- **APA wording:** sentence-case headings, *M*, *SD*, *SE* and the other standard symbols in italics, readable variable names ("FaceType" becomes "Face type").
- **Sample size:** *N* goes in the note. It comes from what the analysis reports or, when its tables don't say, from the data saved in the file (rows that pass the filter with no missing values in the analysis's variables). For mixed models it gives both levels: participants (or schools, groups) and observations.
- **Layouts APA expects:** descriptive statistics with variables in rows, correlation matrices with numbered columns and asterisks instead of *p* rows.
- **What only you can add is highlighted:** a vague title, a missing heading or an unclear abbreviation is marked in yellow in the pasted table or figure. Under each one, click a to-do for what to write, with an example, and how to remove the yellow afterwards.
- **Fits the page:** tables paste in Times New Roman 12, with column widths measured so nothing wraps. A wide table steps down to as little as 9 pt. If it's still too wide, it asks for a landscape page, and if even that's too narrow, it asks you to split the table.
- **APA figures** (with JASP installed: on Linux from Flathub, on Windows 0.98.8 or later, on a Mac 0.99.0 or later): the file's plots appear below the tables as APA figures, with their own numbers, a title and a note. Each plot is redrawn in APA style from your data when Coralline's rerun matches JASP's results. Otherwise JASP's own picture goes inside the APA title and note. Titles say what the figure shows instead of JASP's headings joined by colons; a suggested title is highlighted for you to check. A figure too wide for the page asks for a landscape page.

In the app:

- **Only the tables for your report:** assumption checks (normality, equal variances) start out of the numbering, and you can leave out or put back any table. The tables after it are renumbered. Two descriptives tables with the same numbers are pointed out.
- **Copy one table or all of them**, for Word and Google Docs or as plain text with tabs between columns. The list shows which tables you've copied, remembers it for next time, and says what's still to do in your document. If a copied table gets a new number or new values, it asks you to copy it again.
- **See what changed:** **What changed** on each table and figure (or <kbd>W</kbd>) lists every APA 7 rule that changed something, with each value before and after ("Std. Deviation" to *SD*, "0.3967" to ".40") and the APA section it comes from.
- **Reloads when JASP saves the file**, keeping your place. If the file can't be read, it says so and keeps trying.
- **Find and filter:** search tables by name, number ("table 3") or a variable in them ("adverts"), or show only the tables still to copy.
- **Number the first table** to match your paper (start at Table 4 if three tables come before). Each file remembers its own.
- **Light, dark, pink and green themes** (green is JASP's own), or follow the system. Works in a narrow window too: the table and figure list opens as a drawer.
- **Hide the table and figure list** (or press <kbd>B</kbd>) to give the tables the whole window.
- **Feedback and problems** at the bottom of the table and figure list (and in the menu) opens a GitHub issue with the version and system filled in (needs a free GitHub account).
- **Recent files** (also in the menu once a file is open), preview size, and keyboard shortcuts for everything (press <kbd>F1</kbd>). Single-key shortcuts can be turned off in the menu, for screen readers.

The four themes, from the top: light, dark, pink and green. In the green theme the app marks the parts to finish in red, because yellow barely shows on green.

![The top bar, the table and figure list and the first table of the Sleep example in the light, dark, pink and green themes, one above the other; the table and the figure are marked as still having parts to finish](docs/screenshot-themes.png)

## Use

1. Save your work in JASP.
2. Open the `.jasp` file in Coralline: drop it on the window, click **Open JASP file**, or use **Open With** on the file. You can also start it with a file: `coralline results.jasp`.
3. Click **Copy APA table** on a table or **Copy APA figure** on a figure (or press <kbd>C</kbd>; <kbd>K</kbd> goes to the next one and <kbd>J</kbd> to the previous one), then paste it into your document. **Copy picture only** copies just the figure's picture.
4. Replace what is highlighted in yellow (click the to-do above the table or figure for what to write), then remove the yellow: in Word, **Home › Text Highlight Colour › No Colour**; in Google Docs, the highlighter, then **None**.

To see a file's tables as JSON instead: `coralline --json results.jasp`. On Windows the terminal's prompt comes back straight away and the output follows it: press Enter afterwards for a new prompt.

## Notes

- Coralline was called jAPAsp up to version 0.1.0. Installing Coralline removes the old jAPAsp, and your settings move over.
- Only what is saved in the file is shown. Save again in JASP and the app reloads the tables and figures by itself.
- Tables and figures are numbered in the order they appear in the file, tables from the number set in the menu.
- **Limitation:** means, *SD*s and similar values always keep the zero before the decimal point (0.45), as APA asks for statistics that can be greater than 1. For a variable that can't go above 1, such as a proportion from 0 to 1, APA's rule would also allow .45, but the app can't tell a variable's limits from the file. Remove those zeros by hand if you want them gone.
- macOS builds are new: tell us through **Feedback and problems** if anything looks wrong.
- The APA code sits in JASP's own results-page code (`ui/vendor/jasp`), so the tables come out as JASP draws them.
- The APA 7 rules for figures, each with its source in the Publication Manual and how far Coralline meets it: [docs/figures/RULES.md](docs/figures/RULES.md).
- Building from source and the tests: [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md). Bug reports and fixes: [CONTRIBUTING.md](CONTRIBUTING.md).

## License

AGPL-3.0-or-later, because the table code comes from JASP, which is AGPL-3.0. See [LICENSE](LICENSE).

The fonts are under the SIL Open Font License 1.1: Inter in the window (`ui/fonts`), and Noto Sans, for some characters in the figures (`src-tauri/fonts`), each with its licence alongside.

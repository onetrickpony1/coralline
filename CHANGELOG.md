# Changelog

## Unreleased

### Features
- **Open With for .jasp files on every system.** On Linux the file manager offers Coralline for `.jasp` files (with JASP's own file type, so both apps are listed). On Windows, right-click a `.jasp` file and choose **Open with › Coralline**; JASP stays the app a double-click opens. On a Mac, **Open With** in Finder and dropping a file on the Dock icon open it in Coralline, also when Coralline is already open. Uninstalling removes all of it.
- **Uninstall.** `install.sh --uninstall` and `install.ps1 -Uninstall` remove Coralline with its menu entries, settings and work files, and on Windows Coralline is listed in **Settings › Apps** with an **Uninstall** button. The README lists every folder Coralline writes to.
- **A Coralline app on the Mac.** The installer puts **Coralline** in the Applications folder of your home folder, so it opens from Finder, Launchpad and Spotlight instead of only from Terminal.

### Fixes
- **Tables JASP left empty or couldn't compute are no longer shown in red.** Their card says "Empty in JASP" or "Not computed in JASP" with a small information mark, in the list too, because nothing went wrong in Coralline. Red stays for real problems.
- **The error colour in the light theme is a little deeper**, so the figures' status line stays readable on the coloured background.
- **All interface text meets WCAG AA contrast** in every theme, with and without Reduce effects. Tables left out of the report are no longer faded: a dashed edge and faint hatching set them apart, and their text keeps full contrast. The dark theme's menu, theme names and key hints are lighter, the main buttons keep their white text readable over their whole shine and get darker, not lighter, on hover, and the search box, number fields, switches that are off and the chosen filter (All, To copy, Copied) have edges you can see.
- **Files whose names aren't valid UTF-8** (possible on Linux) open from the file dialog and by dropping them on the window. Before, nothing happened.
- **Left-out tables and copy marks stay on their tables** when an analysis is deleted or moved in JASP. Before, they moved to whichever table took its place. Settings saved by earlier versions move over by themselves.
- **"Same numbers as Table N" only for real repeats.** Tables are compared row by row, and round numbers like 2.00 no longer count, so tables with different means and SDs aren't flagged.
- **C and T no longer copy a left-out table** as "Table " with no number. Coralline asks you to put it in your report first.
- **Figures work like tables in the list:** the list follows them while you scroll, search and the To copy and Copied filters include them, J and K reach them, and C and T copy the current figure. Copied figures get a tick.
- **A file opened from the command line with a relative path** (`coralline data.jasp`) is remembered by its full path, so it opens again from recent files and keeps its own settings.
- **Figures of optimised models are redrawn.** Mixed models and other analyses fitted by an optimiser rerun to 5 or 6 matching digits, which the check took for a mismatch, so they kept JASP's picture (for example the Larks and Owls example). Numbers now match when they agree to within 1 part in 10,000, or differ by less than a hundredth of the last decimal JASP shows; p values are compared on a log scale and counts must match exactly. A rerun of other data or another analysis still keeps JASP's picture.
- **Failed figure runs say why.** Instead of an empty message or "No such file or directory", you see R's own error, that R ran out of memory or was stopped, that the run took too long, or that JASP's Flatpak isn't installed, in a few short lines.
- **Figures work when the cache folder's path has a colon, a space or a quote** in it.
- **Figures are checked against the version of the file that was rerun.** If JASP saved the file during a run, the check used the new version's tables and pictures.
- **The glass is lit from above everywhere.** Panes have a bright top edge and only a faint rim at the sides and bottom. Menus, the shortcuts sheet, the toast and the table list in narrow windows now float above the cards. Pressed buttons look pressed in, fields sit slightly into the glass, and the main button no longer glows in the dark theme. Reduce effects also turns off the last highlights and shadows on small controls.
- **The installer's last line is right on every system.** It mentions the app menu only when an entry was made: not on a Mac, and not on Linux without WebKitGTK, where it now says to run the installer again once WebKitGTK is installed.
- The window no longer has permission to change its own icon from the page, which nothing used. The theme icon is still changed by the app itself.
- **Windows: `coralline --version`, `--help` and `--json` print in the terminal** they were typed in. They printed nothing before. Opening the window still shows no console.
- **Windows: installing keeps your PATH as it was.** The installer added its folder by rewriting the user PATH with every `%VARIABLE%` in it filled in, so entries such as `%USERPROFILE%\...` stopped following their variable. It now changes only its own entry and leaves the rest untouched.
- **Installing and updating keep working while a new version is being released.** A new release is published only once the builds for every platform are in it. Before, it was published first, and installs failed for a few minutes (or for good on a platform whose build failed).
- A release can no longer come out under a version number different from the one the program reports, which is also the one filled into **Feedback and problems**.
- **The installers check the download** against the release's SHA-256 checksums (`SHA256SUMS`, new in each release) and stop with a clear message, installing nothing, when it doesn't match.
- A release only goes out after every test passes, and the installers themselves are now checked on every change.
- A test of the real app window on Linux (`tools/window-smoke.sh`, run before releases) opens a file, the menu, the shortcuts, Feedback and the file dialog in a hidden compositor, with screenshots. It found that the file dialog still dropped names that aren't UTF-8; it no longer does.
- **Updating Coralline no longer marks copied tables as "JASP's values changed".** Copy marks now remember JASP's own values, so a table whose numbers are the same but whose APA version changed in an update says so quietly and still counts as copied. Marks from earlier versions are checked once: those whose copy still matches carry over, and the rest say that either Coralline or JASP changed.
- **A slow reload can no longer replace the file you just opened.** If JASP saved one file while you opened another, the first file's reload could finish last and bring it back. The newest open now always wins, and a save while a file is being read is no longer missed.
- **Search and filter start fresh for each file.** Opening another file (or closing one) clears the search and sets the filter back to All, so the next file doesn't open with its tables hidden. Its figures and reload state start fresh too.
- **With every table left out, the page says so** instead of "nothing to copy" or "Every table is copied", the filter goes back to All, and Copy all is off. Shift+C says why nothing was copied.
- **The keyboard focus stays on the table** after Leave out of report (on Put in report), Put in report (on Copy APA table), closing What changed with W, a reload, and a table leaving the To copy view (on the next table).
- **The table list button says what is shown** (Show or Hide the table list) in narrow windows, where the list is a drawer, and after resizing.
- **Shift+C copies all tables with Caps Lock on.** It copied only the current table.
- **The shortcuts window lists only shortcuts that work**: with single-key shortcuts off, K, J, C and the others are left out.
- **A to-do's highlight button no longer turns Show highlights on for good** when highlights are hidden: they show again until Coralline is closed.
- **What changed no longer says your results are the same as in JASP** when cells were taken out or merged (p values as stars, merged pairs); it names those changes.
- **Coralline starts with damaged settings** (for example a recent-files list that isn't a list) instead of showing a blank window, and the 50 files whose settings are kept are the 50 opened last.
- **Ctrl+R no longer says "Couldn't reload"** when the file was read but its save time couldn't be.
- **Missing values follow the file's own list.** A value you took off JASP's missing-value list (for example NA for Namibia, or a full stop) was still counted as missing in the sample size. JASP's default list is used only for a file that has none.
- **Text in a scale variable is missing in the sample size**, as it is in JASP's analysis (for example "unknown" in an age column that was changed to Scale).
- **Meta-analyses count only the studies the analysis uses:** a study missing a moderator, the clustering, subgroup or study-level variable, or the standard error of PET-PEESE, WAAP-WLS, selection models or penalized meta-analysis no longer counts towards the number of studies and the total N.
- **Mixed models give the number of participants as N** (the levels of the random-effects grouping factor), not the number of rows. With more than one grouping factor there is no N from the data.
- **Participants and clusters are counted by their label**, as JASP counts groups: two codes with the same label are one participant (or one study in a clustered meta-analysis).
- **A standalone forest plot counts every study with an effect size**, as JASP draws it, not only those with every other variable filled in.
- **A value column with leftover labels** (JASP's "has labels" switched off) is counted by its values, both in the sample size and in redrawn figures.
- **One-sample t tests with missing values** get the range of N, as the other t tests do, instead of "sample sizes differ".
- **SEM, factor analyses and PCA on a covariance matrix** take N from the sample size you typed, not from the matrix's rows.
- **File names that aren't UTF-8** no longer crash Coralline at start (`coralline FILE`, `--json`, opening from the file manager), and such a file still opens from the recent files after a restart.
- **The app-menu launcher keeps working after an update** while Coralline was open: changing the theme no longer points it at the deleted old program. Paths with spaces, quotes, `$` or `%` are written the way launchers read them.
- **`coralline --json` into a closed pipe** (`| head`) ends quietly instead of with a panic message.
- **A file with a bad byte in its results** (text that isn't UTF-8) opens, with that character shown as a replacement mark, instead of not opening at all.
- **Correlation matrices of four or more variables are redrawn.** Every one failed with "node stack overflow" and kept JASP's picture (for example in the Album Sales, Auction and College Success examples).
- **Repeated measures ANOVAs with a space in a factor or level name are redrawn**, such as JASP's default "RM Factor 1" with "Level 1". Their rerun failed, so none of their plots could be redrawn.
- **Contingency tables with a layer variable rerun** instead of failing with "no data!".
- **An analysis that runs out of time says so.** When the rerun stops an analysis after 3 minutes, the reason given is that it took longer than 3 minutes, not the error the analysis made of being stopped.
- **A long error no longer fills a figure card.** The card shows its first line, cut short; the whole text is in the tooltip and in `coralline --figures`.
- **Markup in a file can't take over the window.** Titles, notes, footnotes and cells in a .jasp file are HTML. Coralline now keeps only the formatting JASP uses (italics, bold, subscripts and the like) and removes links, forms, page redirects, styles, table parts, frames and event handlers, in the preview, in **What changed**, in figure titles and notes, and in what is copied to Word. The window also refuses to leave the app's own page.
- **A small file can't fill the memory or the disk, or hang Coralline.** A .jasp file is a zip, and a few megabytes can unpack to gigabytes. Coralline now stops reading at generous limits (48 MB and 2 million values of results, 1 GB of data, 64 MB per plot picture and 128 MB of JASP's pictures per file, far above real JASP files) and says the file is too large. The interactive copy of a plot that JASP keeps with the results, which grows with the number of rows (a growth curve on a few hundred people fills tens of megabytes), isn't kept and doesn't count, so such files still open (up to 1 GB of results). The data is unpacked into Coralline's cache folder instead of the system's temporary folder, and deleted straight after. Files with other data in front of or after the zip are refused, JASP's R gets a fresh copy that Coralline writes itself, counting the sample size stops after 10 seconds and ignores a missing-value list over 64 KB (the data then gives no sample size), figures are not redrawn from data that isn't laid out as JASP writes it, and opening a file no longer holds up the window.
- **Math functions keep their lower case in axis titles**: log(Frequency) and sin⁻¹ no longer become Log(Frequency) and Sin⁻¹. The word inside the brackets gets its capital: log(Income Level).
- **Statistics and units keep their case in figures**: df, SD and units in brackets such as (ms), (mg/L) and (cm²) are no longer capitalised. As in the APA manual, t-test, p-value and z-score are written t Test, p Value and z Score as nouns, in the plural too (Results of t Tests), and keep the hyphen before a noun (t-Test Results, p-Value Plot), in table titles as well. A word after a bracket gets its capital: Time (Log Scale). A distribution's name keeps its capital: Beta(1, 1).
- **Variable names in figures are written readably**, the way tables write them, in axis and legend titles, panel headings, figure titles and the note: TimeOfDay becomes Time of Day, exam_score becomes Exam Score, and height_cm becomes Height (cm), in tables too. Names only you can write out, such as drp, and names like iPhone stay as they are (drp-score becomes drp-Score), and units at the end of a name keep their spelling: freq_Hz becomes Freq (Hz) and bp_mmHg becomes bp (mmHg). **What changed** no longer lists axis titles that stayed the same, and shows the variable's name instead of JASP's internal code.
- **Safer figure titles.** A title with quotes or HTML in it can no longer break the copied figure's picture or run anything in the window.
- **A plot of one group gets that group's N.** Descriptives split by a variable draws a correlation plot per group, and each figure's note gave the whole data set's N (1,846 instead of 142 in the Datasaurus example).
- **SEM path diagrams are redrawn.** The rerun gave the model no variables, so it drew no path diagram and filled no tables, and the figure fell back to JASP's picture with no clear reason.
- **Group variables used as numbers are rerun with their values.** An ordinal or nominal column that an analysis reads as a scale (a GLM's weights, for example) got R's group codes in the rerun, so the model differed and every plot kept JASP's picture (the Turbines example).
- **Randomised quantile residuals no longer look like a mismatch.** In a binomial or Poisson GLM without a set seed, these plots now say their points are random in every run. Their outlier table no longer stops the analysis's other plots from being checked.
- **Analyses with random parts are not rerun**, as their pictures stay JASP's anyway. Machine learning, forecasts (Prophet), MCMC and bootstrap analyses no longer add up to 3 minutes each to a figure run.
- **JASP's own pictures fit the page.** When a plot can't be redrawn, JASP's picture is sized like a redrawn one, no wider than a landscape page and no taller than the page allows. Before, a big correlation matrix came out 9.6 inches wide.
- **A renamed group keeps its value.** When an analysis reads a group variable as numbers, a group whose label was renamed ("low" for 1) is rerun with its value, as JASP does, instead of being missing.
- **Only analyses that really draw at random keep JASP's picture for that reason.** PLS-SEM and the Learn Stats and Learn Bayes lessons that set a seed are now rerun and checked like other analyses, Bayesian state space models count as random, and SEM and PLS-SEM with bootstrapped standard errors do too.
- JAGS analyses no longer fail with "Could not locate R function". They are not rerun now, as their plots are random draws.
- **Suggested figure titles keep what tells figures apart.** The method, group or subset in JASP's own title stays in the suggestion: SEM by Sum Score: Thorndike and SEM by Sum Score: Feldt instead of five times SEM by Sum Score, Correlation Between y and x: Dino for each Datasaurus plot, Mean Hostility by Disgustingness for Gender: Female. Box plots are suggested as Distribution of Score by Group and descriptives plots as Mean Score by Group, so they no longer share a title, and one pair's scatter plot is titled Correlation Between Revise and Exam instead of naming every variable of the matrix. A figure whose title is the same as an earlier figure's gets a to-do to say how it differs.
- **Titles that say too little get a to-do.** Titles made only of JASP's section names, variable names and their levels, such as Boxplots: Score, Estimates Plots: Age or Descriptives Plots: Gender: Male, are replaced by a suggested title to check, or, when Coralline can't suggest one, marked to say what the figure shows (APA 7, 7.25). Bayesian plots such as Inferential Plots: Critical Recall: Prior and Posterior get the plot's own title, Prior and Posterior Distributions of Effect Size δ for Critical Recall.
- **Only plots of a Bayes factor are titled Sequential Analysis of the Bayes Factor.** A Bayes factor design's stopping probabilities, an A/B test's probabilities and sequential interval estimates keep their own titles.
- **Figure to-dos work like table to-dos.** Each is a button that explains what to write and points at its yellow part in the preview, the title or the line of the note it belongs to.
- **Correlation plots no longer say their straight line is a smoothed (loess) fit.** The note now says it is the least-squares regression line. The Scatter plots section's smoother setting only describes the scatter plots.
- **Mixed-model notes give both levels of the data**: N = 130 participants (260 observations), as APA asks for multilevel data (6.43), in tables and figures.

## 0.3.0 - 2026-11-23

### Features
- **Panel letters.** A figure with several panels gets bold capital letters (A, B, C) at each panel's top left. On narrow panels the letter sits above the heading. Long headings wrap at their spaces, or after a hyphen they already have, and shrink to 7 pt before a word is ever split.
- **Figure notes describe each panel**, the way the APA manual does: "Panel A: Strength. Panel B: Closeness." Headings keep the capitals JASP gave them. A heading that is only a symbol or a code, like "mu" or "Hu", gets a to-do in its place instead.
- **Shapes for four or more groups.** Four or more groups whose colours can't be told apart also get their own point shape or line style.

### Fixes
- **Redrawn figures follow APA 7 more closely.** In a sample of 57 checked cases, about 30% fewer faults were left.
- **Colours you can tell apart.** Groups whose colours sat too close together, or too pale on the white page, are stepped in lightness, so two or three groups reach 3:1 where they can. Each colour keeps its own hue, so a blue group stays blue. Pale bars, boxes and lines get a dark outline, and no group's fill is left near white. A figure's panels give a group the same colour in every panel. Colours that carry meaning, like traffic lights or risk-of-bias levels, stay as JASP drew them, and so does a figure whose legend is a panel of its own, so it always matches the plot.
- **Leading zeros the APA way.** Values that can't exceed 1 lose their leading zero (.42): correlations, proportions, probabilities, reliability coefficients, rates, sensitivity and specificity, relative frequencies, autocorrelations and the probability shaded under a density. Values that can exceed 1 keep theirs.
- **Tick and category labels fit.** Crowded ticks on side-by-side panels are thinned, and the gap between panels grows so their end labels no longer meet. Long category names wrap or are set at two heights. A short panel shows fewer ticks, and all labels on an axis use the same number of decimals.
- **No gridlines or grey backgrounds**, as APA asks, on plots from other packages too.
- **Confidence intervals in APA form** in figure text: 95% CI [.20, .45].
- **Fonts.** Text drawn in a plot is set between 8 and 14 pt once printed, in most plots. Chinese and other text the main font can't draw uses an installed font that can. If none is installed, a to-do says which font to install. A legend too wide for the picture goes into two rows.
- **Figures don't fail because of the styling.** If one styling step goes wrong, that part of the figure is left as JASP drew it, and **What changed** says so. The rest of the figure is still styled. Your JASP file is never changed. Network centrality plots and the meta-analysis traffic-light plot no longer fail with "invalid font type".

## 0.2.1 - 2026-11-21

### Fixes
- **Figures redraw from files saved by JASP 0.95 and 0.96.** Their data uses a two-column layout Coralline couldn't read, so every figure fell back to JASP's own picture. Now these files are redrawn in APA style like newer ones, and the sample size in table notes is counted from them too.
- **Values are read the way JASP reads them.** Numbers written with thousands separators ("5,553") are no longer treated as missing. Groups coded "1.0" show as "1". Labelled values use JASP's 10-digit rounding. "nan" counts as missing, and each column's own missing-value codes are applied when counting the sample size.

## 0.2.0 - 2026-11-21

### Changes
- **jAPAsp is now called Coralline.** The command is `coralline`, and the project lives at github.com/onetrickpony1/coralline (old links forward there). Install Coralline with the new line in the README; it removes the old jAPAsp install. Your theme, recent files and other settings move over by themselves the first time Coralline starts.
- **A new icon:** a Maltese limestone cliff drawn as a chart, in the same four colours.
- **Copies paste in Times New Roman 12**, one of the fonts APA 7 lists, with a blank line in that font between tables. A table too wide for a portrait page takes the largest type that fits, down to 9 pt. If 9 pt is still too wide, a to-do asks for a landscape page, and the table takes the largest size from 9 to 12 pt that fits there. If it's too wide even then, a to-do asks you to split it in two. Pages are A4 (portrait) and Letter (landscape), so a table that fits works on either paper size. Figures use the same page widths: a figure wider than a portrait page asks for a landscape page, and one wider than 9 in asks you to make it smaller. Each to-do explains what to do in Word and Google Docs.

### Features
- **APA figures** (Linux, with JASP's Flatpak): the file's plots appear below the tables as APA figures, numbered apart from the tables, each with a copy button. A plot is redrawn in APA style from your data when its rerun in JASP's own R matches JASP's results; otherwise JASP's own picture goes inside the APA title and note. `coralline --figures FILE.jasp` prints the same as JSON. Text stays between 8 and 14 pt: a figure too wide for a portrait page keeps its size and asks for a landscape page, and busy correlation matrices grow until their panels are readable. A title that names no variable gets a suggested one from the plot's axes, marked for you to check. **Copy picture only** puts just the picture on the clipboard, for when pasting the whole figure leaves it out.

### Fixes
- **The Linear Regression descriptives plot no longer fails** with "{} is not iterable". Figures whose plot has named parts, like that one, showed this error instead of the figure. They now appear like the others.
- **Figures work with JASP 0.99.** Older files get the options JASP 0.99 added, renamed analyses and options are updated the way JASP does, each module runs with its own packages, and correlation plots no longer take minutes. Box plot outliers are called outliers, and PROCESS diagrams lose a stray legend.
- **The menu scrolls** when the window is too short to show all of it.
- **What changed explains the correlation table's missing last column**: it would only hold the dash for the variable against itself.
- **On Windows the taskbar and Start menu icon follow the theme.** They stayed blue in dark mode, because Windows takes them from the big window icon and the shortcuts, which the app didn't change. A taskbar pin follows too.

## 0.1.0 - 2026-11-20

### Features
- **First version.** Open a saved JASP file and copy any of its tables as an APA 7 table, with what only you can add highlighted.
- **A new look.** Liquid glass panels over soft colour, with light, dark, pink and green themes (or follow the system). Green is JASP's own, with red to-do marks because yellow barely shows on it, and a new icon: the psychology psi with the J of JASP.
- **Fast on any computer.** The background is painted once and only floating menus blur what is behind them, so scrolling and theme changes stay smooth. Jumping to a table scrolls with an eased animation. **Reduce effects** in the menu turns off transparency and animation for slower computers, and comes on by itself when the system asks for less motion or transparency.
- **The icon matches the theme**: blue in light, dark grey in dark, pink in pink, green in green. Choose one in the menu to keep it. On Linux the app installs its own desktop entry, so Wayland taskbars show the icon instead of a generic one.
- **Reloads when JASP saves**, keeping your place. The sync symbol next to the file name, a clear glass bead, spins when the tables update; click it to reload now. Also: search and filter tables (to copy / copied), a count of copied tables, recent files, copy all tables, copy as plain text, number the first table, jump to each highlight, hide highlights in the preview, preview size, and keyboard shortcuts (press F1).
- **Every column has a heading, as APA 7 asks.** Pairs and paths ("Revise – Exam", "Framing → Justification") become one first column headed "Variables" or "Path", and empty headings are named after what the column holds (Predictor, Source, Model, Test). "Variable" is used only when the column lists the analysis's own variables; anything unsure says "[Add heading]".
- **More columns are named for you.** Post hoc comparisons become one "Comparison" column ("Beer – Wine"), and confusion matrices, hypotheses, factors, effects and meta-analysis parameters get their headings. Across JASP's examples, columns asking for a heading went from 106 to 54; the rest depend on the field (audit, machine learning) and stay highlighted.
- **Sample size from the data.** When an analysis's tables don't report *N* (correlations, reliability), it is counted from the data saved in the file: rows that pass the filter and have every variable the analysis uses. Frequency data adds up its counts, and when missing values give each test its own *N* the note gives the range.
- **Sample size for more analyses.** Frequency data (contingency tables, multinomial and log-linear tests) adds up its counts, using the real values when JASP stores them as codes. SEM models written as syntax find their variables. Full-information maximum likelihood counts every row with any value. Regression and GLM weights no longer stop the count.
- **A range when each test has its own N.** With missing values handled per variable or pair (t-tests, paired tests, pairwise correlations), the note says "*N*s range from 8 to 9 because of missing values" instead of asking you.
- **Sample size the way APA's sample tables do it.** Meta-analyses say "Number of studies = 18, total *N* = 2,899" (and the number of effects for multilevel models) instead of a wrong *N*. Tables that show their own sample, tables without numbers and audit settings no longer ask for one. Binomial summary data gets *N* = successes + failures, and JAGS models use their own *n*.
- **See exactly what was changed.** A **What changed** button on each table (or <kbd>W</kbd>) lists every rule that changed something, why APA 7 asks for it, and each value before and after, compared with the table as JASP shows it: decimals, leading zeros, abbreviations, italics, headings, notes, the title and the layout.
- **One-line install and updates.** Install with one line on Windows, Linux or macOS (see the README); run it again to update. On Linux it adds jAPAsp to the app menu.
- **The command is now `japasp`** (it was `japasp-tool`). Your theme, recent files and other settings move over by themselves the first time the new version starts. `japasp --version` prints the version.
- **Hide the table list.** The button at the left of the title bar (or <kbd>B</kbd>) folds the list of tables away so the tables use the whole window, and brings it back. The app remembers your choice.
- **Feedback and problems** in the menu opens a feedback form on GitHub with the app version and your system filled in. The menu and the bottom of the table list also say who made jAPAsp, with a link to the GitHub profile.
- **Only the tables for your report.** Assumption checks (normality, equal variances, collinearity diagnostics) start out of the numbering, and **Leave out** / **Put in report** on any table takes it out of the numbering and Copy all, or puts it back. The tables after it are renumbered.
- **Progress you can finish.** The ring counts the tables you've copied ("2 of 5 tables copied") instead of tables "ready", which the yellow parts kept at zero, and a copied table gets a tick in the list. The filters are All, To copy and Copied.
- **Help with the yellow parts.** Clicking a to-do under a table explains what to write, with an example from the table (a title naming its variables in the order the table shows them, up to four, with a prompt in place of short names like "drp"; what to do with such a name), jumps to that spot, and says how to remove the yellow in Word and Google Docs.
- **Notes on tables:** a line says when a table uses smaller type to fit the page, and when it has extras some courses don't use (VS-MPR, both Student and Welch rows) and how to turn them off in JASP.
- **Clearer wording.** "What changed" starts with "Your results are the same as in JASP"; copy messages say "Paste it, then finish the yellow part"; the README starts with what the app does for you and puts the double-click installer first.
- **Works in a narrow window.** Below 760 px the table list opens as a drawer (button or <kbd>B</kbd>), and the reload button stays visible.
- **Each file keeps its own first table number.** Search finds a table by its number ("table 1" no longer matches tables 10 and 11), and a clear button empties the search.
- **Know when you're finished.** After copying, the list and ring stay amber while yellow parts are left in your document, and the line under the ring names them ("Still to do in your document: 3 yellow parts (Tables 1, 2)"). A copied table with yellow parts keeps a small yellow dot beside its tick.
- **Copy again when a number changes.** Leaving a table out, changing the first number or new values from JASP marks the copied tables affected ("You copied this as Table 3. It's now Table 2"), in the list, on the card and in the message.
- **Copies are remembered** for each file, so the ticks are still there the next day.
- **Fewer yellow dots.** Nearly every table asks for a better title, so a table with only that to do gets a yellow ring; the filled, pulsing dot is kept for extra work (headings, names, a landscape page).
- **Same numbers, two tables.** When two descriptives tables repeat the same means and *SD*s (the t test's Group Descriptives and the Descriptives analysis), the second says so and offers to leave it out.
- **Plainer guidance.** Student and Welch rows, and VS-MPR, come with the exact JASP tick box and "your other numbers don't change"; left-out assumption checks say they're usually reported in a sentence; the start screen and Leave out say your JASP file is never changed.
- **The to-dos sit above the table**, so their help is on screen next to a tall table, and clicking one only scrolls if the spot is out of sight.
- **What changed** lists one line per rule, opened with a click, has a **Hide changes** button at the end, and says when a value was only highlighted for you to explain.
- **Tidier cards and title bar.** **Copy APA table** is the one main button; Copy as plain text and Leave out are in a small menu on each card. The theme choice moved into the menu, with names. With a file open, the menu also has Open recent and Close file. In a narrow window the title bar stays on one row and keeps the file name.
- **Progress in the title bar** when the table list is hidden; click it to bring the list back.
- **The dark theme's main buttons are a muted blue**, so they read as the main action on graphite.
- **The list shortens titles that start the same** ("… Charisma" under Post Hoc Comparisons) and wraps to two lines; group counts are the tables in your report.
- **Search finds variables and labels** inside tables ("adverts", "Welch").
- **Single-key shortcuts can be turned off** in the menu, for screen readers. Tab leaves the menu closed behind it, and <kbd>W</kbd> moves the focus into What changed.
- **The reload button shows whether the file is watched**: a green dot when JASP's saves reload the tables, an empty one when not.
- In the To copy view, a copied table leaves the list after a moment. Messages appear in the bottom right, away from what you're reading.
- **Gentle motion throughout.** Menus drop from their buttons and fold away, to-do help, What changed and its rules rise in and sink out, switching to-dos crossfades the help, tables fade back in after a search or filter, a new tick pops into the list, and the start screen and file view fade in. Reduce effects turns it all off.
- **A Mac installer download** (`jAPAsp-install-mac.zip`) next to the Windows one.

### Fixes
- **Levene's test in ANOVA** ("Test for Equality of Variances") and the quality-control normality summary now start out of the report like other assumption checks.
- **Group sizes are *n*** in descriptives by group, as APA asks; *N* stays for the whole sample.
- **No space before a full stop after an italic word** in notes ("group *Treat*." instead of "group *Treat* .").
- **Settings for the files you use most are kept**: the 50 remembered are now the 50 most recently used, not the first 50 opened.
- **The marks in the table list line up**: the yellow dots were wider than the others and sat higher, because they picked up the to-do row's style.
- <kbd>Esc</kbd> in the keyboard shortcuts window no longer clears the search; Number the first table can't be changed with no file open; the table list header no longer jumps while it folds away.
- **The copy buttons are always on screen.** A wide table made the page wider than the window and pushed **Copy APA table** off the right edge, even on a 1366 px laptop screen. Long notes now wrap at the page width in the preview, as they do when pasted.
- **A failed reload no longer says the tables were updated.** If the file couldn't be read (JASP still writing it), the app said "Tables updated" and kept the old numbers. It now says the tables are from before, and tries again at the next check.
- **Copied ticks survive a reload** and belong to the right tables.
- **Student's whole *df* shows without decimals** ("42") next to Welch's ("37.86"), instead of "42.00".
- **Tables JASP couldn't compute, or left empty, are shown as such** instead of disappearing and shifting the numbers.
- **Analyses with the same name are numbered** ("Linear Regression (2)"); the list shows the tidied table titles, with the full title on hover.
- **The installers say plainly when there's nothing to download** (no internet, or no release yet), instead of PowerShell's red "Not Found" error.
- **Files with only plots** say so, instead of "no results tables".
- **No match** says which filter is on and offers Clear search and Show all tables.
- **<kbd>K</kbd> goes to the next table and <kbd>J</kbd> to the previous one.**
- **The shortcuts list opens with <kbd>F1</kbd>**, which works on any keyboard, rises in with a short animation and closes with F1 again; <kbd>?</kbd> needed Shift, and / alone starts a search.
- Caps Lock no longer turns off <kbd>C</kbd>, and shortcuts don't fire behind the keyboard shortcuts window.
- The "!" on the reload button, which looked like an error, is gone; its tooltip says when the file isn't being watched and where to turn that on.
- Easier to read and use with a keyboard or screen reader: grey text has at least 4.5:1 contrast, the list's dots and ticks have text for screen readers, arrow keys move between theme, filter and icon choices, and the menu is announced as a set of options.
- The start screen's hint is centred, Reduce effects makes the menu fully solid, and copy messages are solid and say "the yellow part" instead of "the 1 highlight".
- **App search shows the chosen icon straight away (KDE).** After you picked another app icon colour, KDE's app search and menu kept the old icon for up to a minute; now they update at once.
- **"Match theme" fits its button.** In the menu's App icon choice, the "Match theme" label ran past the edges of its highlighted box; the button now takes the width its text needs.
- **One yellow.** The to-do bubbles under each table are the same glass as the other buttons, with the sidebar's pulsing yellow dot instead of a yellow fill; the flash when jumping to a highlight uses that yellow too. Highlights inside the tables stay bright yellow, as they paste.
- **Smooth status dots.** The dots next to each table in the sidebar had jagged, pixelated edges; they are now drawn smooth, and the yellow ones (still to do) pulse gently. Reduce effects stops the pulse.
- **Correlation tables with confidence intervals follow APA.** Each interval goes in square brackets under its *r* (".24 [−.10, .54]") instead of separate Lower and Upper rows, with a note saying so. Correlations show two decimals (a third only for values under .01), the copy uses true minus signs, and JASP's significance note becomes "*p < .05. **p < .01. ***p < .001."
- **Smooth scrolling on Linux.** A workaround for blank windows on older NVIDIA drivers made WebKit copy every frame through memory, and it was on for everyone. It now applies only on Wayland with NVIDIA drivers older than 545. Setting `WEBKIT_DISABLE_DMABUF_RENDERER` yourself still wins.
- **Files with very large numbers open.** A meta-analysis file in JASP's Data Library didn't open ("number out of range"); now it does.
- **Missing values are counted the way JASP counts them.** The sample size now leaves out values stored as "nan", values matching the file's empty-value list ("." and others), and missing levels in nominal columns. Wide-format measurement data gets no count from rows.
- **Checked against all of JASP's examples.** Every table in JASP's 124 Data Library files was run through the copier. Fixes from that: pairs written with any JASP symbol become one column, empty columns are removed, "NaN" becomes a dash, and small values follow the decimals instead of showing as 8.72×10⁻⁴.
- Audit files and quality-control measurement data no longer take *N* from the data's rows: those rows are a population or single measurements, and the tables give the real sample.

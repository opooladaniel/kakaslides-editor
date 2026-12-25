# Kakaslides: kit for testing with people

Use this to watch 3 to 5 people use Kakaslides for the first time. Five people find most of the big
problems; after that you mostly see the same things again. One session takes about 40 minutes.

## Who to ask

People who make (or want to make) YouTube videos but have not used Kakaslides. A mix helps: one who edits
in CapCut or DaVinci Resolve, one who has only used phone apps, one who has never edited. Not people who
watched you build it.

## Before the session

- [ ] A computer with the current build installed, sound on, and a mouse (not only a trackpad).
- [ ] A folder on the desktop called `Test files` with: 3 pictures, 1 character PNG with a see-through
      background, 1 music track, a 30 to 60 second voice recording, and its script as a `.txt`.
- [ ] Screen and voice recording running (OBS, or Xbox Game Bar with Win+Alt+R). Ask first.
- [ ] This sheet printed, one copy per person, for your notes.
- [ ] Kakaslides open on an empty project. Clear the error log (File menu → Show the error log, delete
      the file) so each session starts clean.

## What to say at the start (read it out)

> Thanks for helping. I'm testing the app, not you: if something is hard, that's the app's fault and exactly
> what I need to see. Please think out loud: say what you're looking for, what you expect to happen, and
> what surprises you. I won't help unless you're completely stuck, and I may answer questions with "what
> would you try?". You can stop at any time.

Then stay quiet. Count to ten before helping. If you must help, write down what you said.

## Tasks

Give one at a time, on paper, worded exactly like this. Don't use the app's own button names out loud.

| # | Task (say this) | Done when | Give up after |
| --- | --- | --- | --- |
| 1 | "Make a 10-second intro: a black screen that says the name of a novel, then one of the pictures with a line of text on it." | Two or more slides, one with the picture as background | 6 min |
| 2 | "Add the music so it plays under the whole thing, and make it quieter." | Music on the timeline, volume lowered | 4 min |
| 3 | "Add the voice recording. Then get the words to show on screen while the voice speaks." | Voice on the timeline, captions visible in the preview | 7 min |
| 4 | "One of the names in the captions is spelled wrong. Fix it." | Caption text corrected (by hand or from the script) | 4 min |
| 5 | "Make the slides change in time with what the voice says." | Slides re-timed from the narration | 5 min |
| 6 | "Put the character picture on top of one slide and make it slide in from the side." | Image layer with two keyframes | 6 min |
| 7 | "Make a thumbnail for YouTube with big text and the character, and save it." | A 1280×720 JPG saved | 5 min |
| 8 | "Save the project, then make the video file." | An MP4 on disk that plays | 4 min |

If time is short, do 1, 2, 3, 7 and 8.

## What to write down while watching

For each task: **finished alone / finished with a hint / gave up**, and the time. Then tally these:

| Watch for | Example | Tally |
| --- | --- | --- |
| Looked in the wrong place first | Opened Export to find the thumbnail | |
| Didn't notice something happened | Added music, didn't see it on the timeline | |
| Read a label and guessed wrong | Thought "Voice" meant text-to-speech | |
| Clicked something that looked clickable but wasn't (or the reverse) | Tried to drag the preview text on a slide | |
| Lost work or thought they had | Undo went further than expected | |
| Asked "how do I…" | Any question is a finding: write the exact words | |
| Error message they didn't understand | Write the message down | |
| Delight | "Oh nice", a smile: note what caused it | |

Write down exact quotes when you can. "I thought this would…" sentences are the most useful.

## After the tasks (5 minutes)

Ask, in this order:

1. What was the most annoying part?
2. What did you expect to find that wasn't there?
3. Would you use this for your own video? What would stop you?

Then the ten standard questions below (the System Usability Scale). They circle 1 (strongly disagree) to
5 (strongly agree) on paper, without you watching.

1. I think that I would like to use Kakaslides frequently.
2. I found Kakaslides unnecessarily complex.
3. I thought Kakaslides was easy to use.
4. I think that I would need the support of a technical person to be able to use Kakaslides.
5. I found the various functions in Kakaslides were well integrated.
6. I thought there was too much inconsistency in Kakaslides.
7. I would imagine that most people would learn to use Kakaslides very quickly.
8. I found Kakaslides very cumbersome to use.
9. I felt very confident using Kakaslides.
10. I needed to learn a lot of things before I could get going with Kakaslides.

**Score:** for questions 1, 3, 5, 7, 9 take the answer minus 1; for 2, 4, 6, 8, 10 take 5 minus the answer.
Add the ten numbers and multiply by 2.5. That gives 0 to 100. About 68 is average for software; above 80
people tend to recommend it; below 50 means serious trouble. With five people the number is rough: use it to
compare this round with the next one, not as a grade.

## After each session

- [ ] Save the recording as `P1.mp4`, `P2.mp4`…
- [ ] Copy the error log (File menu → Show the error log) next to it as `P1-errors.jsonl`. It lists any
      errors with the clicks before them, which saves guessing what they did.
- [ ] Within the hour, write the three worst moments from memory, before they blur.

## After all sessions

Put every problem in one table and sort it:

| Problem | People who hit it (of 5) | How bad for them | Fix idea |
| --- | --- | --- | --- |
| | | Blocked / slowed down / annoyed | |

Fix first what **blocked** two or more people. Problems one person was only annoyed by can wait. Then run
the same tasks with new people and compare completion, times and the score.

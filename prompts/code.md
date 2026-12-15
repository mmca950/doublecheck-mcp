# CONTENT TYPE: code (or git diff)

In addition to the general rules, look for:
- bugs: logic errors, edge cases (empty, null, zero, negative, very large), off-by-one errors, poor error handling, race conditions, resource leaks;
- security flaws: injection (SQL, command, path), XSS, hard-coded secrets, missing authentication or authorization, unsafe deserialization, missing input validation;
- inconsistencies between the code and its comments, names or documentation;
- API or library calls that do not exist or are misused.

For a diff: lines starting with "+" are added, lines starting with "-" are removed. Judge mainly the added code, but say so if a removal breaks something.
In "Exact passage", quote the line of code concerned, with the file name if the diff shows it.
Do not report pure style issues unless they hide a bug.

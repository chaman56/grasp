import { describe, expect, test } from 'vitest'
import { countChanges, parseDiff } from '../src/main/diff'

const one = (text: string) => {
  const files = parseDiff(text)
  expect(files).toHaveLength(1)
  return files[0]!
}

describe('parseDiff', () => {
  test('numbers added, removed and context lines', () => {
    const file = one(`diff --git a/a.ts b/a.ts
index 111..222 100644
--- a/a.ts
+++ b/a.ts
@@ -1,3 +1,4 @@
 one
-two
+TWO
+extra
 three
\\ No newline at end of file
`)
    expect(file).toMatchObject({ path: 'a.ts', status: 'modified', addedLines: [2, 3], deletions: [{ after: 1, old: 2, count: 1 }] })
    expect(file.lines).toEqual([
      { kind: ' ', no: 1, old: 1, text: 'one' },
      { kind: '-', no: null, old: 2, text: 'two' },
      { kind: '+', no: 2, old: null, text: 'TWO' },
      { kind: '+', no: 3, old: null, text: 'extra' },
      { kind: ' ', no: 4, old: 3, text: 'three' },
    ])
    expect(countChanges(file)).toEqual({ added: 2, removed: 1 })
  })

  test('handles zero-context hunks and ignores blank lines in counts', () => {
    const file = one(`diff --git a/a.ts b/a.ts
--- a/a.ts
+++ b/a.ts
@@ -4,2 +3,0 @@
-gone
-
@@ -9,0 +8,2 @@
+new
+
`)
    expect(file.deletions).toEqual([{ after: 3, old: 4, count: 1 }])
    expect(file.addedLines).toEqual([8])
  })

  test('does not mistake changed content for headers', () => {
    const file = one(`diff --git a/a.sql b/a.sql
--- a/a.sql
+++ b/a.sql
@@ -1 +1 @@
--- old comment
+++ new comment
`)
    expect(file.path).toBe('a.sql')
    expect(file.lines.map((l) => l.text)).toEqual(['-- old comment', '++ new comment'])
  })

  test('reads status and paths of added, deleted, renamed and binary files', () => {
    const files = parseDiff(`diff --git a/new.ts b/new.ts
new file mode 100644
--- /dev/null
+++ b/new.ts
@@ -0,0 +1 @@
+x
diff --git a/old b/x.ts b/old b/x.ts
deleted file mode 100644
--- a/old b/x.ts\t
+++ /dev/null
@@ -1 +0,0 @@
-x
diff --git "a/say \\"hi\\".ts" "b/say \\"bye\\".ts"
similarity index 100%
rename from "say \\"hi\\".ts"
rename to "say \\"bye\\".ts"
diff --git a/logo.png b/logo.png
Binary files a/logo.png and b/logo.png differ
`)
    expect(files.map(({ path, oldPath, status }) => ({ path, oldPath, status }))).toEqual([
      { path: 'new.ts', oldPath: null, status: 'added' },
      { path: 'old b/x.ts', oldPath: null, status: 'deleted' },
      { path: 'say "bye".ts', oldPath: 'say "hi".ts', status: 'renamed' },
      { path: 'logo.png', oldPath: null, status: 'binary' },
    ])
  })

  test('returns nothing for an empty diff', () => expect(parseDiff('')).toEqual([]))
})

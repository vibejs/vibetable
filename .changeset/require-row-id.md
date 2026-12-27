---
'@usevibejs/table': minor
---

**Breaking:** `useTable()` throws when rows can be selected but the table has no `getRowId`. The index of a row is then its id, so a selection and a bulk action apply to other records after the data changes. Set `getRowId`, or `enableRowSelection: false` in a table that selects nothing.

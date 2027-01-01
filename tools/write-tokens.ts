import { writeFileSync } from "node:fs";

import { tokenStyles } from "./token-styles.ts";

for (const [file, text] of Object.entries(tokenStyles)) writeFileSync(file, text);

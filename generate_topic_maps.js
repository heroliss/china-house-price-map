#!/usr/bin/env node
const { redirects } = require("./scripts/lib/site-files");
const views = [...redirects.keys()].filter(key => !["gba", "jingjinji"].includes(key));
require("./generate_redirect_pages").writeRedirects(views);

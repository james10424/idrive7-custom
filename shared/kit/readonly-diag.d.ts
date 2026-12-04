// The kit module as the built app sees it (kit/tools/build.py copies kit/runtime/ into the app as kit/): editor
// types only, so shared/ code that requires "../kit/readonly-diag" gets its types. Not shipped.
import m = require("../../kit/runtime/readonly-diag");
export = m;

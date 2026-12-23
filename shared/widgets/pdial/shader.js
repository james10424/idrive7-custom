"use strict";
/** The "pdial" widget's fragment shader (GLSL ES 1.00, in pdial.glsl) for its cluster-render effect layer; index.js sends its uniforms. */
module.exports = require("../glsl")(
  require("path").join(__dirname, "pdial.glsl"),
);

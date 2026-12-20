/* Copyright 2017 Mozilla Foundation
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */
'use strict';
var coreFonts = require('../../core/fonts.js');
var coreFontRenderer = require('../../core/font_renderer.js');
var displayFontLoader = require('../../display/font_loader.js');
var sharedUtil = require('../../shared/util.js');
var FontRendererFactory = coreFontRenderer.FontRendererFactory;
var FontFaceObject = displayFontLoader.FontFaceObject;
var ProblematicCharRanges = coreFonts.ProblematicCharRanges;
var PRIVATE_USE_OFFSET_START = coreFonts.PRIVATE_USE_OFFSET_START;
var PRIVATE_USE_OFFSET_END = coreFonts.PRIVATE_USE_OFFSET_END;
var isInt = sharedUtil.isInt;
var checkProblematicCharRanges = function checkProblematicCharRanges() {
 function printRange(limits) {
  return '[' + limits.lower.toString('16').toUpperCase() + ', ' + limits.upper.toString('16').toUpperCase() + ')';
 }
 var numRanges = ProblematicCharRanges.length;
 if (numRanges % 2 !== 0) {
  throw new Error('Char ranges must contain an even number of elements.');
 }
 var prevLimits, numChars = 0;
 for (var i = 0; i < numRanges; i += 2) {
  var limits = {
   lower: ProblematicCharRanges[i],
   upper: ProblematicCharRanges[i + 1]
  };
  if (!isInt(limits.lower) || !isInt(limits.upper)) {
   throw new Error('Range endpoints must be integers: ' + printRange(limits));
  }
  if (limits.lower < 0 || limits.upper < 0) {
   throw new Error('Range endpoints must be non-negative: ' + printRange(limits));
  }
  var range = limits.upper - limits.lower;
  if (range < 1) {
   throw new Error('Range must contain at least one element: ' + printRange(limits));
  }
  if (prevLimits) {
   if (limits.lower < prevLimits.lower) {
    throw new Error('Ranges must be sorted in ascending order: ' + printRange(limits) + ', ' + printRange(prevLimits));
   }
   if (limits.lower < prevLimits.upper) {
    throw new Error('Ranges must not overlap: ' + printRange(limits) + ', ' + printRange(prevLimits));
   }
  }
  prevLimits = {
   lower: limits.lower,
   upper: limits.upper
  };
  numChars += range;
 }
 var puaLength = PRIVATE_USE_OFFSET_END + 1 - PRIVATE_USE_OFFSET_START;
 if (numChars > puaLength) {
  throw new Error('Total number of chars must not exceed the PUA length.');
 }
 return {
  numChars: numChars,
  puaLength: puaLength,
  percentage: 100 * (numChars / puaLength)
 };
};
describe('Fonts', function () {
 it('checkProblematicCharRanges', function () {
  var EXPECTED_PERCENTAGE = 45;
  var result = checkProblematicCharRanges();
  expect(result.percentage).toBeLessThan(EXPECTED_PERCENTAGE);
 });
 describe('glyph path commands', function () {
  var MALICIOUS_ARG = '0); c.injected(); (0';
  function buildTrueTypeFontData() {
   var header = [
    0x00, 0x01, 0x00, 0x00, 0x00, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00
   ];
   var cmap = [
    0x00, 0x00, 0x00, 0x01, 0x00, 0x03, 0x00, 0x01, 0x00, 0x00, 0x00, 0x0C,
    0x00, 0x04, 0x00, 0x18, 0x00, 0x00, 0x00, 0x02, 0x00, 0x02, 0x00, 0x00,
    0x00, 0x00, 0xFF, 0xFF, 0x00, 0x00, 0xFF, 0xFF, 0x00, 0x01, 0x00, 0x00
   ];
   var glyf = [
    0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x37, 0x0A, 0x14, 0x00
   ];
   var loca = [
    0x00, 0x00, 0x00, 0x09
   ];
   var tables = [
    ['cmap', cmap],
    ['glyf', glyf],
    ['loca', loca]
   ];
   var data = header.slice();
   var offset = header.length + 16 * tables.length;
   var i, j;
   for (i = 0; i < tables.length; i++) {
    var tag = tables[i][0], length = tables[i][1].length;
    for (j = 0; j < 4; j++) {
     data.push(tag.charCodeAt(j));
    }
    data.push(0, 0, 0, 0);
    data.push(offset >> 24 & 0xFF, offset >> 16 & 0xFF, offset >> 8 & 0xFF, offset & 0xFF);
    data.push(length >> 24 & 0xFF, length >> 16 & 0xFF, length >> 8 & 0xFF, length & 0xFF);
    offset += length;
   }
   for (i = 0; i < tables.length; i++) {
    data = data.concat(tables[i][1]);
   }
   return data;
  }
  function getGlyphPath(fontMatrix) {
   var renderer = FontRendererFactory.create({
    data: buildTrueTypeFontData(),
    fontMatrix: fontMatrix
   }, false);
   return renderer.getPathJs('A');
  }
  function CanvasContextMock() {
   this.calls = [];
  }
  ['save', 'restore', 'transform', 'scale', 'translate', 'moveTo', 'lineTo', 'quadraticCurveTo', 'bezierCurveTo', 'injected'].forEach(function (name) {
   CanvasContextMock.prototype[name] = function () {
    this.calls.push([name].concat(Array.prototype.slice.call(arguments)));
   };
  });
  function drawGlyph(cmds) {
   var font = new FontFaceObject({ loadedName: 'g_font_1' }, { isEvalSupported: true });
   var objs = {
    get: function (name) {
     expect(name).toEqual('g_font_1_path_A');
     return cmds;
    }
   };
   var ctx = new CanvasContextMock();
   font.getPathGenerator(objs, 'A')(ctx, 10);
   return ctx.calls;
  }
  it('should compile glyph paths with numeric arguments', function () {
   var cmds = getGlyphPath([
    0.001,
    0,
    0,
    0.001,
    0,
    0
   ]);
   expect(cmds.length).toEqual(6);
   expect(cmds[0]).toEqual({ cmd: 'save' });
   expect(cmds[1]).toEqual({
    cmd: 'transform',
    args: [
     0.001,
     0,
     0,
     0.001,
     0,
     0
    ]
   });
   expect(cmds[2].cmd).toEqual('scale');
   expect(cmds[3]).toEqual({
    cmd: 'moveTo',
    args: [
     10,
     20
    ]
   });
   expect(cmds[4]).toEqual({
    cmd: 'lineTo',
    args: [
     10,
     20
    ]
   });
   expect(cmds[5]).toEqual({ cmd: 'restore' });
  });
  it('should replace non-number glyph path arguments with 0', function () {
   var cmds = getGlyphPath([
    0.001,
    0,
    0,
    0.001,
    0,
    MALICIOUS_ARG
   ]);
   expect(cmds[1]).toEqual({
    cmd: 'transform',
    args: [
     0.001,
     0,
     0,
     0.001,
     0,
     0
    ]
   });
   for (var i = 0, ii = cmds.length; i < ii; i++) {
    var args = cmds[i].args || [];
    for (var j = 0, jj = args.length; j < jj; j++) {
     expect(typeof args[j]).toEqual('number');
    }
   }
  });
  it('should not execute code from a malicious FontMatrix when drawing a glyph', function () {
   var calls = drawGlyph(getGlyphPath([
    0.001,
    0,
    0,
    0.001,
    0,
    MALICIOUS_ARG
   ]));
   expect(calls).toEqual([
    ['save'],
    [
     'transform',
     0.001,
     0,
     0,
     0.001,
     0,
     0
    ],
    [
     'scale',
     10,
     -10
    ],
    [
     'moveTo',
     10,
     20
    ],
    [
     'lineTo',
     10,
     20
    ],
    ['restore']
   ]);
  });
  it('should not evaluate glyph path arguments as code in the display layer', function () {
   var calls = drawGlyph([
    { cmd: 'save' },
    {
     cmd: 'transform',
     args: [
      1,
      0,
      0,
      1,
      0,
      MALICIOUS_ARG
     ]
    },
    { cmd: 'scale' },
    { cmd: 'restore' }
   ]);
   var called = calls.map(function (call) {
    return call[0];
   });
   expect(called).toEqual([
    'save',
    'transform',
    'scale',
    'restore'
   ]);
   expect(calls[2]).toEqual([
    'scale',
    10,
    -10
   ]);
  });
 });
});
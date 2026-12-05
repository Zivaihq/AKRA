import * as preact from 'preact';
import * as hooks from 'preact/hooks';
import * as compat from 'preact/compat';

const React = Object.assign({}, preact, hooks, compat);
React.createElement = preact.h;
React.h = preact.h;
React.Fragment = preact.Fragment;
React.default = React;

window.ArgonReact = React;
window.preact = preact;

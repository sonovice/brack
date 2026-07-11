# Standardize Signal voltage conventions

All Modules share a virtual-voltage convention: pitch uses 1 V/octave with C4 at 0 V, nominal audio and bipolar modulation use -5 V to +5 V, unipolar modulation uses 0 V to 10 V, and Gates and Triggers switch between 0 V and 10 V. Fixing these units makes independently implemented Modules interoperable and preserves the familiar reasoning model of hardware modular synthesis.

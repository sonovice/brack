# Require an explicit delay in feedback paths

The DSP graph rejects instantaneous cycles, but feedback remains available when every cycle contains a Feedback Delay that delays the Signal by one sample. This keeps graph scheduling deterministic and makes the timing consequence visible in the Rack instead of introducing a hidden block delay or requiring substantially more expensive cyclic graph evaluation.

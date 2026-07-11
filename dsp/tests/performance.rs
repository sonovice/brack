use rack_dsp::{Cable, Engine, MidiMessage, ModuleKind, ModuleSpec};
use std::time::{Duration, Instant};

fn reference_engine() -> Engine {
    let mut engine = Engine::new(48_000.0);
    for (id, kind) in [
        ("midi", ModuleKind::MidiInput),
        ("vco-a", ModuleKind::Vco),
        ("vco-b", ModuleKind::Vco),
        ("envelope", ModuleKind::Adsr),
        ("filter-a", ModuleKind::MultimodeFilter),
        ("filter-b", ModuleKind::MultimodeFilter),
        ("vca-a", ModuleKind::Vca),
        ("vca-b", ModuleKind::Vca),
        ("lfo", ModuleKind::Lfo),
        ("mixer", ModuleKind::Mixer),
        ("eq", ModuleKind::ParametricEq),
        ("shape", ModuleKind::Waveshaper),
        ("output", ModuleKind::AudioOutput),
    ] {
        engine.add_module(ModuleSpec::new(id, kind)).unwrap();
    }
    for (source, source_port, target, target_port) in [
        ("midi", "pitch", "vco-a", "pitch"),
        ("midi", "pitch", "vco-b", "pitch"),
        ("midi", "gate", "envelope", "gate"),
        ("midi", "trigger", "envelope", "trigger"),
        ("vco-a", "out", "filter-a", "in"),
        ("vco-b", "out", "filter-b", "in"),
        ("lfo", "out", "filter-a", "cutoff-cv"),
        ("filter-a", "lowpass", "vca-a", "in"),
        ("filter-b", "lowpass", "vca-b", "in"),
        ("envelope", "out", "vca-a", "cv"),
        ("envelope", "out", "vca-b", "cv"),
        ("vca-a", "out", "mixer", "in-1"),
        ("vca-b", "out", "mixer", "in-2"),
        ("mixer", "left", "eq", "in"),
        ("eq", "out", "shape", "in"),
        ("shape", "out", "output", "left"),
    ] {
        engine
            .connect(Cable::new(source, source_port, target, target_port))
            .unwrap();
    }
    for note in 48..64 {
        engine
            .midi(
                "midi",
                MidiMessage::NoteOn {
                    note,
                    velocity: 100,
                },
            )
            .unwrap();
    }
    engine
}

#[test]
fn reference_patch_p99_stays_below_eighty_percent_of_the_quantum_budget() {
    let mut engine = reference_engine();
    let mut left = [0.0; 128];
    let mut right = [0.0; 128];
    for _ in 0..20 {
        engine.render_into(&mut left, &mut right);
    }

    let mut samples = Vec::with_capacity(500);
    for _ in 0..500 {
        let began = Instant::now();
        engine.render_into(&mut left, &mut right);
        samples.push(began.elapsed());
    }
    samples.sort_unstable();
    let p99 = samples[samples.len() * 99 / 100];
    let limit = Duration::from_secs_f64(128.0 / 48_000.0 * 0.8);
    eprintln!("reference Patch p99: {p99:?}, limit: {limit:?}");
    if cfg!(debug_assertions) {
        eprintln!("timing assertion is enforced by the release benchmark");
        return;
    }
    assert!(p99 < limit, "p99 {p99:?} exceeded {limit:?}");
    assert!(left.iter().chain(&right).all(|sample| sample.is_finite()));
}

#[test]
fn deterministic_reference_render_has_characteristic_energy() {
    let mut engine = reference_engine();
    let mut left = [0.0; 128];
    let mut right = [0.0; 128];
    let mut energy = 0.0_f64;
    for _ in 0..100 {
        engine.render_into(&mut left, &mut right);
        energy += left
            .iter()
            .map(|sample| (*sample as f64).powi(2))
            .sum::<f64>();
    }
    let rms = (energy / 12_800.0).sqrt();
    assert!(rms.is_finite());
    assert!(rms > 0.005 && rms < 1.0, "unexpected RMS: {rms}");
}

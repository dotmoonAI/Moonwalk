//! Hears "Hey Moonwalk", and whether somebody is talking at all. It runs on this computer alone: no sound is saved or sent anywhere.

use sherpa_onnx::{KeywordSpotter, KeywordSpotterConfig, OnlineStream, VadModelConfig, VoiceActivityDetector};
use std::{collections::VecDeque, path::{Path, PathBuf}};

const FILES: [(&str, &[u8]); 4] = [
    ("encoder.onnx", include_bytes!("../ear/encoder.onnx")),
    ("decoder.onnx", include_bytes!("../ear/decoder.onnx")),
    ("joiner.onnx", include_bytes!("../ear/joiner.onnx")),
    ("tokens.txt", include_bytes!("../ear/tokens.txt")),
];
// The name in the model's own spelling, said as one word or as two. `:` makes it easier to hear, `#` is how sure it must be.
const NAME: &str = "▁HE Y ▁MO ON W AL K :1.5 #0.25 @moonwalk\n▁HE Y ▁MO ON ▁W AL K :1.5 #0.25 @moonwalk\n";
const RATE: i32 = 16_000;
/// Quieter than this is an empty room, however quiet that room is.
const HUSH: f32 = 0.0015;

/// The engine loses its place in long silences. So it only runs while someone is talking, and starts
/// fresh each time. Whether it catches the name depends on where it starts, so two ears start
/// at different moments: one with the half second from before they spoke, one without.
pub struct Ear {
    spotter: KeywordSpotter,
    streams: Option<[OnlineStream; 2]>,
    before: VecDeque<Vec<f32>>,
    /// How loud the room is when nobody talks.
    room: f32,
    quiet: usize,
}

impl Ear {
    pub fn new(folder: &Path) -> Result<Self, String> {
        let folder = unpack(folder, &FILES)?;
        let path = |name| Some(folder.join(name).to_string_lossy().into_owned());
        let mut config = KeywordSpotterConfig { keywords_buf: Some(NAME.into()), ..Default::default() };
        config.model_config.transducer.encoder = path("encoder.onnx");
        config.model_config.transducer.decoder = path("decoder.onnx");
        config.model_config.transducer.joiner = path("joiner.onnx");
        config.model_config.tokens = path("tokens.txt");
        config.model_config.num_threads = 1;
        let spotter = KeywordSpotter::create(&config).ok_or("The wake word didn’t load.")?;
        Ok(Self { spotter, streams: None, before: VecDeque::new(), room: 0.002, quiet: 0 })
    }

    /// Takes a tenth of a second of 16-bit sound, and says whether it just heard its name.
    pub fn hear(&mut self, bytes: &[u8]) -> bool {
        let sound = numbers(bytes);
        let loud = (sound.iter().map(|x| x * x).sum::<f32>() / sound.len().max(1) as f32).sqrt();
        self.room = loud.max(1e-4).min(self.room * 1.03);
        let talking = loud > HUSH.max(self.room * 2.5);
        self.quiet = if talking { 0 } else { self.quiet + 1 };
        if self.streams.is_none() && !talking {
            self.before.push_back(sound);
            if self.before.len() > 5 { self.before.pop_front(); }
            return false;
        }
        let streams = self.streams.get_or_insert_with(|| {
            let both = [self.spotter.create_stream(), self.spotter.create_stream()];
            for earlier in self.before.drain(..) { both[0].accept_waveform(RATE, &earlier); }
            both[1].accept_waveform(RATE, &[0.0; 560]);
            both
        });
        let mut named = false;
        for stream in streams.iter() {
            stream.accept_waveform(RATE, &sound);
            while !named && self.spotter.is_ready(stream) {
                self.spotter.decode(stream);
                named = self.spotter.get_result(stream).is_some_and(|r| !r.keyword.is_empty());
            }
        }
        if named || self.quiet > 8 {
            self.streams = None;
            self.before.clear();
            self.before.push_back(sound);
        }
        named
    }
}

fn numbers(bytes: &[u8]) -> Vec<f32> { bytes.chunks_exact(2).map(|b| i16::from_le_bytes([b[0], b[1]]) as f32 / 32768.0).collect() }
/// The engine only reads files, so they are put next to the app's own.
fn unpack(folder: &Path, files: &[(&str, &[u8])]) -> Result<PathBuf, String> {
    let folder = folder.join("ear");
    std::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    for (name, bytes) in files {
        let file = folder.join(name);
        if std::fs::metadata(&file).map(|m| m.len()).ok() != Some(bytes.len() as u64) {
            std::fs::write(file, bytes).map_err(|e| e.to_string())?;
        }
    }
    Ok(folder)
}

/// Tells a voice from a door, a keyboard or a fan, so nothing else ever leaves this computer.
pub struct Voices(VoiceActivityDetector);

impl Voices {
    pub fn new(folder: &Path) -> Result<Self, String> {
        let folder = unpack(folder, &[("voice.onnx", include_bytes!("../ear/voice.onnx"))])?;
        let mut config = VadModelConfig { sample_rate: RATE, num_threads: 1, ..Default::default() };
        config.silero_vad.model = Some(folder.join("voice.onnx").to_string_lossy().into_owned());
        config.silero_vad.threshold = 0.5;
        config.silero_vad.min_silence_duration = 0.1;
        config.silero_vad.min_speech_duration = 0.1;
        config.silero_vad.window_size = 512;
        config.silero_vad.max_speech_duration = 60.0;
        VoiceActivityDetector::create(&config, 30.0).map(Self).ok_or("The part that hears voices didn’t load.".into())
    }
    /// Takes the next piece of 16-bit sound, and says whether somebody is talking.
    pub fn hear(&mut self, bytes: &[u8]) -> bool {
        self.0.accept_waveform(&numbers(bytes));
        // It collects what was said, which nobody here needs.
        self.0.clear();
        self.0.detected()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Instant;

    #[test]
    fn knows_its_name() {
        let folder = std::env::temp_dir().join("moonwalk-ear");
        let started = Instant::now();
        let mut ear = Ear::new(&folder).unwrap();
        println!("the ear opened in {:?}", started.elapsed());
        for (file, right) in [("hey-moonwalk", true), ("quiet-then-hey-moonwalk", true), ("he-did-the-moonwalk", false), ("something-else", false)] {
            let sound = std::fs::read(format!("tests/sounds/{file}.raw")).unwrap();
            let started = Instant::now();
            let heard = sound.chunks(3200).filter(|c| ear.hear(c)).count();
            println!("{file}: {:.1} s of sound took {:?}, heard its name {heard} times", sound.len() as f32 / 32000.0, started.elapsed());
            assert_eq!(heard, right as usize, "{file}");
            for _ in 0..23 { ear.hear(&[0; 3200]); }
        }
    }

    #[test]
    fn knows_a_voice_from_a_noise() {
        let mut voices = Voices::new(&std::env::temp_dir().join("moonwalk-ear")).unwrap();
        let mut heard = |sound: &[u8]| { let n = sound.chunks(2048).filter(|c| voices.hear(c)).count(); for _ in 0..20 { voices.hear(&[0; 2048]); } n as f32 * 0.064 };
        for file in ["hey-moonwalk", "something-else"] {
            let started = Instant::now();
            let long = heard(&std::fs::read(format!("tests/sounds/{file}.raw")).unwrap());
            println!("{file}: heard {long:.1} s of voice in {:?}", started.elapsed());
            assert!(long > 0.7, "{file}");
        }
        let mut dice = 1u32;
        let mut make = |f: &dyn Fn(f32, u32) -> f32| (0..48_000u32).flat_map(|i| { dice ^= dice << 13; dice ^= dice >> 17; dice ^= dice << 5; ((f(i as f32 / 16_000.0, dice >> 17) * 20_000.0) as i16).to_le_bytes() }).collect::<Vec<u8>>();
        let noise = |n: u32| n as f32 / 16_384.0 - 1.0;
        let long = [make(&|_, n| noise(n) * 0.2), make(&|_, n| noise(n) * 0.02), make(&|t, n| if t % 0.2 < 0.008 { noise(n) } else { 0.0 }), make(&|t, _| if t % 1.0 < 0.15 { (t * 1000.0 * std::f32::consts::TAU).sin() } else { 0.0 })].map(|s| heard(&s));
        assert_eq!(long, [0.0; 4], "a loud fan, a quiet one, a keyboard, a beep");
    }
}

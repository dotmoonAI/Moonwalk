//! Hears "Hey Moonwalk". It runs on this computer alone: no sound is saved or sent anywhere.

use sherpa_onnx::{KeywordSpotter, KeywordSpotterConfig, OnlineStream};
use std::{collections::VecDeque, path::Path};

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
        let folder = folder.join("ear");
        std::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
        for (name, bytes) in FILES {
            let file = folder.join(name);
            if std::fs::metadata(&file).map(|m| m.len()).ok() != Some(bytes.len() as u64) {
                std::fs::write(file, bytes).map_err(|e| e.to_string())?;
            }
        }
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
        let sound: Vec<f32> = bytes.chunks_exact(2).map(|b| i16::from_le_bytes([b[0], b[1]]) as f32 / 32768.0).collect();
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
}

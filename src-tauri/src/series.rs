//! Works out which series a book belongs to from its title, for files that don't say so themselves.
//!
//! A wrong guess costs little: books are only shown as a series when two or more of them share the
//! name, and the name and number can be changed in the app.

/// Words that announce a volume number
const WORDS: [&str; 6] = ["vol", "volume", "book", "bk", "part", "tome"];
const SEPARATORS: [char; 6] = [' ', '-', ',', ':', '–', '—'];

/// A series name and the book's number in it
pub type Series = (String, Option<f32>);

fn number(text: &str) -> Option<f32> {
    let text = text.trim_matches(|c: char| SEPARATORS.contains(&c) || c == '.');
    // Four digits or more are years and the like, not volume numbers
    let whole = text.split('.').next().unwrap_or("");
    if whole.is_empty() || whole.len() > 3 || !text.chars().all(|c| c.is_ascii_digit() || c == '.') {
        return None;
    }
    text.parse().ok()
}

fn clean(tokens: &[&str]) -> Option<String> {
    let name = tokens.join(" ").trim_matches(|c: char| SEPARATORS.contains(&c)).to_string();
    name.chars().any(char::is_alphabetic).then_some(name)
}

/// "Name, Vol. 3", "Name Book 3: Subtitle", "Name #3", "Name v03"
fn marked(tokens: &[&str]) -> Option<Series> {
    for i in 0..tokens.len() {
        let token = tokens[i].to_lowercase();
        let token = token.trim_start_matches(['(', '[']);
        let joined = token
            .strip_prefix('#')
            .or_else(|| token.strip_prefix("vol."))
            .or_else(|| token.strip_prefix('v'))
            .and_then(number);
        let worded = WORDS
            .contains(&token.trim_end_matches(['.', ',']))
            .then(|| tokens.get(i + 1).and_then(|next| number(next)))
            .flatten();
        if let Some(n) = joined.or(worded) {
            if let Some(name) = clean(&tokens[..i]) {
                return Some((name, Some(n)));
            }
        }
    }
    None
}

/// "Name 14", "Name - 03", "Name - 03 - Subtitle"
fn numbered(tokens: &[&str]) -> Option<Series> {
    let between = (1..tokens.len().saturating_sub(2))
        .find(|&i| tokens[i] == "-" && tokens[i + 2] == "-" && number(tokens[i + 1]).is_some());
    if let Some(i) = between {
        return Some((clean(&tokens[..i])?, number(tokens[i + 1])));
    }
    let (last, rest) = tokens.split_last()?;
    let n = number(last)?;
    Some((clean(rest)?, Some(n)))
}

pub fn from_title(title: &str) -> Option<Series> {
    let spaced = title.replace('_', " ");
    let mut text = spaced.trim();
    // "The Final Empire (Mistborn, #1)" names its series in the brackets; "(light novel)" is just noise
    while let Some(open) = text.ends_with([')', ']']).then(|| text.rfind(['(', '['])).flatten() {
        let inside: Vec<&str> = text[open + 1..text.len() - 1].split_whitespace().collect();
        if let Some(found) = marked(&inside) {
            return Some(found);
        }
        let outside = text[..open].trim_end();
        // "Name (Vol. 3)"
        if let [word, n] = inside[..] {
            if WORDS.contains(&word.to_lowercase().trim_end_matches('.')) && number(n).is_some() {
                let tokens: Vec<&str> = outside.split_whitespace().collect();
                return Some((clean(&tokens)?, number(n)));
            }
        }
        text = outside;
    }
    let tokens: Vec<&str> = text.split_whitespace().collect();
    marked(&tokens).or_else(|| numbered(&tokens))
}

#[cfg(test)]
mod tests {
    use super::from_title;

    fn found(title: &str) -> Option<(String, f32)> {
        from_title(title).map(|(name, n)| (name, n.unwrap_or(-1.0)))
    }

    #[test]
    fn reads_the_ways_volumes_are_usually_named() {
        for (title, name, n) in [
            ("Lord of the Mysteries 14", "Lord of the Mysteries", 14.0),
            ("Lord_of_the_Mysteries_14", "Lord of the Mysteries", 14.0),
            ("Overlord, Vol. 3 (light novel)", "Overlord", 3.0),
            ("Overlord Volume 3: The Bloody Valkyrie", "Overlord", 3.0),
            ("Mistborn Book 2", "Mistborn", 2.0),
            ("The Final Empire (Mistborn, #1)", "Mistborn", 1.0),
            ("Berserk v07", "Berserk", 7.0),
            ("Saga #12", "Saga", 12.0),
            ("Spice and Wolf - 05 - Town of Strife", "Spice and Wolf", 5.0),
            ("Red Comet 7.5", "Red Comet", 7.5),
            ("Frieren (Vol. 2)", "Frieren", 2.0),
        ] {
            assert_eq!(found(title), Some((name.to_string(), n)), "{title}");
        }
    }

    #[test]
    fn leaves_ordinary_titles_alone() {
        for title in ["Dune", "1984", "Summer of 1969", "The Harbor Lamp", "14", "Catch-22", "A Room with a View (2019)"] {
            assert_eq!(found(title), None, "{title}");
        }
    }
}

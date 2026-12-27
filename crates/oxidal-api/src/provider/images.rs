// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Tone pictures for the model browser, fetched once through the unit and kept
//! on it, so the browser shows them offline and never talks to image hosts.
//! @see docs/tone3000-account.md
use crate::{Shared, failure};
use axum::{
    body::Body,
    extract::{Path, Query, State},
    http::{StatusCode, header},
    response::{IntoResponse, Response},
};
use image::{DynamicImage, ImageDecoder, ImageFormat, ImageReader};
use std::{io::Cursor, path::PathBuf, sync::Arc, time::Duration};

const MAX_IMAGE: usize = 4 * 1024 * 1024;
const TYPES: [&str; 4] = ["image/png", "image/jpeg", "image/webp", "image/gif"];

/// A tone shows at most this many pictures; the first is the card picture.
const MAX_PICTURES: usize = 8;
/// Small copies are kept under the picture's number plus this.
const SMALL_SLOT: usize = 100;

/// The first picture keeps its original file name, so pictures kept before
/// tones had several still show.
fn paths(root: &std::path::Path, id: u64, n: usize) -> (PathBuf, PathBuf) {
    let dir = root.join("tone-images");
    let name = if n == 0 {
        id.to_string()
    } else {
        format!("{id}-{n}")
    };
    (
        dir.join(format!("{name}.img")),
        dir.join(format!("{name}.type")),
    )
}
pub(crate) fn cached(root: &std::path::Path, id: u64, n: usize) -> Option<(Vec<u8>, String)> {
    let (image, kind) = paths(root, id, n);
    let kind = std::fs::read_to_string(kind).ok()?;
    let bytes = std::fs::read(image).ok()?;
    (TYPES.contains(&kind.as_str()) && !bytes.is_empty() && bytes.len() <= MAX_IMAGE)
        .then_some((bytes, kind))
}
pub(crate) fn store(
    root: &std::path::Path,
    id: u64,
    n: usize,
    bytes: &[u8],
    kind: &str,
) -> std::io::Result<()> {
    let (image, kind_path) = paths(root, id, n);
    std::fs::create_dir_all(image.parent().expect("tone-images"))?;
    let temporary = image.with_extension("tmp");
    std::fs::write(&temporary, bytes)?;
    std::fs::rename(&temporary, &image)?;
    std::fs::write(kind_path, kind)
}
/// Wide enough for a block on the Rig map on a sharp screen.
const SMALL_WIDTH: u32 = 480;

/// A smaller copy for the Rig map, so moving the map does not redraw full
/// photos. `None` when the picture is already small or cannot be read.
fn small(bytes: &[u8]) -> Option<(Vec<u8>, String)> {
    let mut reader = ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .ok()?;
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(8192);
    limits.max_image_height = Some(8192);
    limits.max_alloc = Some(128 * 1024 * 1024);
    reader.limits(limits);
    let mut decoder = reader.into_decoder().ok()?;
    // A phone photo can be stored on its side, with a note to turn it.
    let turn = decoder.orientation().ok()?;
    let mut picture = DynamicImage::from_decoder(decoder).ok()?;
    picture.apply_orientation(turn);
    if picture.width() <= SMALL_WIDTH {
        return None;
    }
    let picture = picture.thumbnail(SMALL_WIDTH, SMALL_WIDTH * 4);
    let mut out = Cursor::new(Vec::new());
    let kind = if picture.color().has_alpha() {
        picture.write_to(&mut out, ImageFormat::Png).ok()?;
        "image/png"
    } else {
        DynamicImage::ImageRgb8(picture.to_rgb8())
            .write_to(&mut out, ImageFormat::Jpeg)
            .ok()?;
        "image/jpeg"
    };
    Some((out.into_inner(), kind.into()))
}
/// The small copy is made once and kept beside the full picture.
fn small_copy(
    root: &std::path::Path,
    id: u64,
    n: usize,
    bytes: &[u8],
) -> Option<(Vec<u8>, String)> {
    let slot = SMALL_SLOT + n;
    cached(root, id, slot).or_else(|| {
        let (bytes, kind) = small(bytes)?;
        // A copy that cannot be kept is still shown this time.
        let _ = store(root, id, slot, &bytes, &kind);
        Some((bytes, kind))
    })
}
/// The tone's first picture: an HTTPS address on a public host, fetched
/// without the account token and with the same redirect rule as downloads.
async fn fetch(url: &str) -> Result<(Vec<u8>, String), &'static str> {
    let url = reqwest::Url::parse(url).map_err(|_| "Invalid picture address")?;
    if !super::download::trusted_redirect(&url) {
        return Err("Untrusted picture address");
    }
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            if attempt.previous().len() > 3 || !super::download::trusted_redirect(attempt.url()) {
                attempt.stop()
            } else {
                attempt.follow()
            }
        }))
        .build()
        .map_err(|_| "Picture client unavailable")?;
    let mut response = client
        .get(url)
        .send()
        .await
        .map_err(|_| "Picture unavailable")?;
    if response.status() != StatusCode::OK {
        return Err("Picture unavailable");
    }
    let kind = response
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.split(';').next())
        .map(|v| v.trim().to_ascii_lowercase())
        .filter(|v| TYPES.contains(&v.as_str()))
        .ok_or("Unsupported picture type")?;
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| "Picture interrupted")? {
        if bytes.len() + chunk.len() > MAX_IMAGE {
            return Err("Picture exceeds 4 MiB");
        }
        bytes.extend_from_slice(&chunk);
    }
    if bytes.is_empty() {
        return Err("Picture was empty");
    }
    Ok((bytes, kind))
}

// Avatar requests take only a tone ID or the current account. The browser
// cannot supply a remote URL. Apply the same download limits as tone images.
async fn avatar(url: Option<String>, cache: &'static str) -> Response {
    let Some(url) = url else {
        return failure(StatusCode::NOT_FOUND, "No profile picture");
    };
    match fetch(&url).await {
        Ok((bytes, kind)) => (
            [
                (header::CONTENT_TYPE, kind),
                (header::CACHE_CONTROL, cache.to_owned()),
            ],
            Body::from(bytes),
        )
            .into_response(),
        Err(e) => failure(StatusCode::BAD_GATEWAY, e),
    }
}

pub(crate) async fn profile_image(State(shared): State<Arc<Shared>>) -> Response {
    match shared
        .account
        .catalog::<super::catalog::Profile>("user", &[])
        .await
    {
        Ok(profile) => avatar(profile.avatar_url, "private, no-store").await,
        Err(e) => failure(StatusCode::BAD_GATEWAY, e),
    }
}

pub(crate) async fn creator_image(
    State(shared): State<Arc<Shared>>,
    Path(id): Path<u64>,
) -> Response {
    if id == 0 {
        return failure(StatusCode::BAD_REQUEST, "Invalid tone");
    }
    match shared.account.tone(id).await {
        Ok(tone) => avatar(tone.user.avatar_url, "private, max-age=86400").await,
        Err(e) => failure(StatusCode::BAD_GATEWAY, e),
    }
}

#[derive(serde::Deserialize)]
pub(crate) struct PictureQuery {
    /// Which of the tone's pictures, counting from 0 (the card picture).
    n: Option<usize>,
    /// `true` for the smaller copy that the Rig map draws.
    #[serde(default)]
    small: bool,
}

pub(crate) async fn tone_image(
    State(shared): State<Arc<Shared>>,
    Path(id): Path<u64>,
    Query(query): Query<PictureQuery>,
) -> Response {
    let n = query.n.unwrap_or(0);
    if id == 0 || n >= MAX_PICTURES {
        return failure(StatusCode::BAD_REQUEST, "Invalid tone");
    }
    let root = shared.config.preset_dir.clone();
    let lookup = root.clone();
    let found = tokio::task::spawn_blocking(move || cached(&lookup, id, n))
        .await
        .ok()
        .flatten();
    let (bytes, kind) = match found {
        Some(hit) => hit,
        None => {
            let tone = match shared.account.tone(id).await {
                Ok(tone) => tone,
                Err(e) => return failure(StatusCode::BAD_GATEWAY, e),
            };
            let Some(url) = tone.images.as_ref().and_then(|i| i.get(n)) else {
                return failure(StatusCode::NOT_FOUND, "This tone has no such picture");
            };
            let (bytes, kind) = match fetch(url).await {
                Ok(hit) => hit,
                Err(e) => return failure(StatusCode::BAD_GATEWAY, e),
            };
            let (saved, saved_kind) = (bytes.clone(), kind.clone());
            // A picture that cannot be kept is still shown this time.
            let _ =
                tokio::task::spawn_blocking(move || store(&root, id, n, &saved, &saved_kind)).await;
            (bytes, kind)
        }
    };
    let (bytes, kind) = if query.small {
        let root = shared.config.preset_dir.clone();
        match tokio::task::spawn_blocking(move || {
            small_copy(&root, id, n, &bytes).unwrap_or((bytes, kind))
        })
        .await
        {
            Ok(picture) => picture,
            Err(_) => {
                return failure(StatusCode::INTERNAL_SERVER_ERROR, "Picture unavailable");
            }
        }
    } else {
        (bytes, kind)
    };
    (
        [
            (header::CONTENT_TYPE, kind),
            (header::CACHE_CONTROL, "private, max-age=86400".to_string()),
        ],
        Body::from(bytes),
    )
        .into_response()
}

#[cfg(test)]
mod tests {
    use super::*;
    fn photo(width: u32, height: u32) -> Vec<u8> {
        let mut out = Cursor::new(Vec::new());
        DynamicImage::ImageRgb8(image::RgbImage::from_pixel(
            width,
            height,
            image::Rgb([120, 90, 60]),
        ))
        .write_to(&mut out, ImageFormat::Jpeg)
        .unwrap();
        out.into_inner()
    }
    #[test]
    fn the_map_gets_a_small_copy_and_the_full_picture_stays() {
        let root = std::env::temp_dir().join(format!("oxidal-small-images-{}", std::process::id()));
        let full = photo(1000, 1333);
        store(&root, 9, 0, &full, "image/jpeg").unwrap();
        let (bytes, kind) = small_copy(&root, 9, 0, &full).unwrap();
        assert_eq!(kind, "image/jpeg");
        let read = image::load_from_memory(&bytes).unwrap();
        assert_eq!((read.width(), read.height()), (480, 640));
        // Kept for next time, without replacing the full picture.
        assert_eq!(cached(&root, 9, SMALL_SLOT).unwrap().0, bytes);
        assert_eq!(cached(&root, 9, 0).unwrap().0, full);
        assert!(small(&photo(300, 200)).is_none(), "already small");
        assert!(small(b"not a picture").is_none());
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn only_known_pictures_are_kept_and_read_back() {
        let root = std::env::temp_dir().join(format!("oxidal-tone-images-{}", std::process::id()));
        assert!(cached(&root, 7, 0).is_none());
        store(&root, 7, 0, b"\x89PNG fake", "image/png").unwrap();
        assert_eq!(
            cached(&root, 7, 0).unwrap(),
            (b"\x89PNG fake".to_vec(), "image/png".into())
        );
        store(&root, 8, 0, b"x", "text/html").unwrap();
        assert!(
            cached(&root, 8, 0).is_none(),
            "an unexpected type is never served"
        );
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn later_pictures_are_kept_apart_from_the_first() {
        let root = std::env::temp_dir().join(format!("oxidal-tone-more-{}", std::process::id()));
        store(&root, 9, 0, b"first", "image/png").unwrap();
        store(&root, 9, 2, b"third", "image/jpeg").unwrap();
        assert_eq!(cached(&root, 9, 0).unwrap().0, b"first");
        assert_eq!(cached(&root, 9, 2).unwrap().0, b"third");
        assert!(cached(&root, 9, 1).is_none());
        std::fs::remove_dir_all(root).unwrap();
    }
}

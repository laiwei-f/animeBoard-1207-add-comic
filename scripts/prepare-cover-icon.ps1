$ErrorActionPreference = "Stop"

$candidates = @(
    "cover.png", "cover.jpg", "cover.jpeg", "cover.webp", "cover.bmp", "cover",
    "public/cover.png", "public/cover.jpg", "public/cover.jpeg", "public/cover.webp", "public/cover.bmp",
    "src-tauri/icons/cover.png", "src-tauri/icons/cover.jpg", "src-tauri/icons/cover.jpeg", "src-tauri/icons/cover.webp", "src-tauri/icons/cover.bmp"
)

$found = $null
foreach ($c in $candidates) {
    if (Test-Path -LiteralPath $c -PathType Leaf) {
        $found = (Resolve-Path -LiteralPath $c).Path
        break
    }
}

if (-not $found) {
    Write-Host "[cover-icon] No cover.* image found. Keeping existing src-tauri/icons."
    exit 0
}

Write-Host "[cover-icon] Found cover image: $found"

$tempInput = $null
$tempRounded = Join-Path $env:TEMP ("anime_tracker_cover_rounded_" + [guid]::NewGuid().ToString("N") + ".png")

try {
    $imgPath = $found
    if ($found.ToLowerInvariant().EndsWith(".webp")) {
        $tempInput = Join-Path $env:TEMP ("anime_tracker_cover_src_" + [guid]::NewGuid().ToString("N") + ".png")
        if (Get-Command magick -ErrorAction SilentlyContinue) {
            & magick $found $tempInput
            $imgPath = $tempInput
        } elseif (Get-Command python -ErrorAction SilentlyContinue) {
            & python -c "from PIL import Image; Image.open(r'$found').convert('RGBA').save(r'$tempInput')"
            $imgPath = $tempInput
        } else {
            throw "Detected .webp cover image, but neither ImageMagick (magick) nor Python Pillow is available to convert it. Please upload cover.png or cover.jpg."
        }
    }

    Add-Type -AssemblyName System.Drawing

    $src = [System.Drawing.Image]::FromFile($imgPath)
    $side = [Math]::Min($src.Width, $src.Height)
    $sx = [int][Math]::Floor(($src.Width - $side) / 2.0)
    $sy = [int][Math]::Floor(($src.Height - $side) / 2.0)

    $size = 1024
    $radius = 225
    $diam = $radius * 2

    # 1. Center-crop and scale cleanly onto a 1024x1024 square buffer
    $scaled = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $gs = [System.Drawing.Graphics]::FromImage($scaled)
    $gs.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $gs.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $gs.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $gs.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
    $gs.Clear([System.Drawing.Color]::Transparent)

    $srcRect = New-Object System.Drawing.Rectangle($sx, $sy, $side, $side)
    $dstRect = New-Object System.Drawing.Rectangle(0, 0, $size, $size)
    $gs.DrawImage($src, $dstRect, $srcRect, [System.Drawing.GraphicsUnit]::Pixel)
    $gs.Dispose()
    $src.Dispose()

    # 2. Fill anti-aliased rounded rectangle path using TextureBrush for smooth transparent corners
    $outBmp = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $go = [System.Drawing.Graphics]::FromImage($outBmp)
    $go.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $go.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $go.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
    $go.Clear([System.Drawing.Color]::Transparent)

    $path = New-Object System.Drawing.Drawing2D.GraphicsPath
    $path.AddArc(0, 0, $diam, $diam, 180, 90)
    $path.AddArc($size - $diam, 0, $diam, $diam, 270, 90)
    $path.AddArc($size - $diam, $size - $diam, $diam, $diam, 0, 90)
    $path.AddArc(0, $size - $diam, $diam, $diam, 90, 90)
    $path.CloseFigure()

    $brush = New-Object System.Drawing.TextureBrush($scaled, [System.Drawing.Drawing2D.WrapMode]::Clamp)
    $go.FillPath($brush, $path)

    $brush.Dispose()
    $path.Dispose()
    $go.Dispose()
    $scaled.Dispose()

    $outBmp.Save($tempRounded, [System.Drawing.Imaging.ImageFormat]::Png)
    $outBmp.Dispose()

    Write-Host "[cover-icon] Generated 1024x1024 rounded transparent icon. Running tauri icon..."
    & npx tauri icon $tempRounded --output src-tauri/icons
    if ($LASTEXITCODE -ne 0) {
        throw "npx tauri icon failed with exit code $LASTEXITCODE"
    }
    Write-Host "[cover-icon] Successfully updated src-tauri/icons from cover image."
} finally {
    if ($tempInput -and (Test-Path -LiteralPath $tempInput)) {
        Remove-Item -LiteralPath $tempInput -Force -ErrorAction SilentlyContinue
    }
    if ($tempRounded -and (Test-Path -LiteralPath $tempRounded)) {
        Remove-Item -LiteralPath $tempRounded -Force -ErrorAction SilentlyContinue
    }
}

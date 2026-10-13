param(
    [string]$OutputDirectory = (Join-Path $PSScriptRoot '..\tests\fixtures\performance')
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$resolvedOutput = [System.IO.Path]::GetFullPath($OutputDirectory)
[System.IO.Directory]::CreateDirectory($resolvedOutput) | Out-Null

function New-TextFixture {
    param(
        [string]$FileName,
        [int]$Width,
        [int]$Height,
        [float]$FontSize,
        [string[]]$Lines,
        [ValidateSet('Png', 'Jpeg')]
        [string]$Format
    )

    $bitmap = [System.Drawing.Bitmap]::new($Width, $Height)
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    $font = [System.Drawing.Font]::new('Arial', $FontSize, [System.Drawing.FontStyle]::Regular)
    $brush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::Black)
    try {
        $graphics.Clear([System.Drawing.Color]::White)
        $graphics.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
        $lineHeight = [Math]::Ceiling($font.GetHeight($graphics) * 1.35)
        $top = 24
        foreach ($line in $Lines) {
            $graphics.DrawString($line, $font, $brush, 24, $top)
            $top += $lineHeight
        }
        $path = Join-Path $resolvedOutput $FileName
        $bitmap.Save($path, [System.Drawing.Imaging.ImageFormat]::$Format)
        Write-Output $path
    }
    finally {
        $brush.Dispose()
        $font.Dispose()
        $graphics.Dispose()
        $bitmap.Dispose()
    }
}

New-TextFixture -FileName 'small-en.png' -Width 720 -Height 180 -FontSize 28 -Format Png -Lines @(
    'OCR7 QUICK BROWN FOX 1234567890'
)
New-TextFixture -FileName 'small-vi.jpg' -Width 720 -Height 180 -FontSize 28 -Format Jpeg -Lines @(
    'OCR7 TIẾNG VIỆT CÓ DẤU 1234567890'
)
New-TextFixture -FileName 'large-en.png' -Width 1920 -Height 1080 -FontSize 30 -Format Png -Lines @(
    'OCR7 PERFORMANCE FIXTURE - ENGLISH',
    'The quick brown fox jumps over the lazy dog.',
    'Pack my box with five dozen liquor jugs.',
    'Screen capture must preserve every pixel.',
    'Warm runs reuse exactly one OCR worker.',
    'Cold runs include worker initialization.',
    'Numbers: 0123456789 9876543210',
    'Symbols: comma, period. colon: slash /',
    'This image contains synthetic text only.',
    'No credentials or user data are included.'
)
New-TextFixture -FileName 'large-vi.jpg' -Width 1920 -Height 1080 -FontSize 30 -Format Jpeg -Lines @(
    'OCR7 DỮ LIỆU ĐO HIỆU NĂNG - TIẾNG VIỆT',
    'Chú cáo nâu nhanh nhẹn nhảy qua hàng rào.',
    'Ảnh chụp màn hình phải giữ đúng từng điểm ảnh.',
    'Lần chạy nóng sử dụng lại đúng một OCR worker.',
    'Lần chạy lạnh bao gồm thời gian khởi tạo.',
    'Số kiểm tra: 0123456789 9876543210',
    'Dấu tiếng Việt: ă â đ ê ô ơ ư á à ả ã ạ',
    'Đây chỉ là dữ liệu tổng hợp để kiểm thử.',
    'Không chứa thông tin hoặc bí mật người dùng.'
)

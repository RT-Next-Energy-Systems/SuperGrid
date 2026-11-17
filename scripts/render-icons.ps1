# Render apps/web/public/icons/*.png from the geometry of icon.svg (S-shaped trace, ADR/design.md 品牌).
# Windows PowerShell 5.1, System.Drawing only. Run: powershell -File scripts/render-icons.ps1
Add-Type -AssemblyName System.Drawing
$out = Join-Path $PSScriptRoot "..\apps\web\public\icons"
$bg = [System.Drawing.ColorTranslator]::FromHtml("#18181b")
$fg = [System.Drawing.ColorTranslator]::FromHtml("#fafafa")

function Render([string]$name, [int]$size, [string]$mode) {
  # mode: round (rounded square, transparent corners), square (full bleed), maskable (full bleed, content in 70% safe zone)
  $bmp = New-Object System.Drawing.Bitmap $size, $size, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = "AntiAlias"; $g.PixelOffsetMode = "HighQuality"; $g.Clear([System.Drawing.Color]::Transparent)
  $k = $size / 100.0
  $bgBrush = New-Object System.Drawing.SolidBrush $bg
  if ($mode -eq "round") {
    $r = 22 * $k; $d = $r * 2; $p = New-Object System.Drawing.Drawing2D.GraphicsPath
    $p.AddArc(0, 0, $d, $d, 180, 90); $p.AddArc($size - $d, 0, $d, $d, 270, 90)
    $p.AddArc($size - $d, $size - $d, $d, $d, 0, 90); $p.AddArc(0, $size - $d, $d, $d, 90, 90); $p.CloseFigure()
    $g.FillPath($bgBrush, $p)
  } else { $g.FillRectangle($bgBrush, 0, 0, $size, $size) }
  $s = 1.0; if ($mode -eq "maskable") { $s = 0.7 }
  $T = { param($x, $y) New-Object System.Drawing.PointF ([single](($x - 50) * $s * $k + $size / 2)), ([single](($y - 50) * $s * $k + $size / 2)) }
  $pts = @(@(74,22),@(38,22),@(30,30),@(30,42),@(38,50),@(62,50),@(70,58),@(70,70),@(62,78),@(26,78)) | ForEach-Object { & $T $_[0] $_[1] }
  $pen = New-Object System.Drawing.Pen $fg, ([single](8 * $s * $k))
  $pen.StartCap = "Round"; $pen.EndCap = "Round"; $pen.LineJoin = "Round"
  $g.DrawLines($pen, [System.Drawing.PointF[]]$pts)
  $fgBrush = New-Object System.Drawing.SolidBrush $fg
  foreach ($c in @(@(74,22), @(26,78))) {
    $pt = & $T $c[0] $c[1]
    $r1 = 6 * $s * $k; $r2 = 2.2 * $s * $k
    $g.FillEllipse($fgBrush, $pt.X - $r1, $pt.Y - $r1, 2 * $r1, 2 * $r1)
    $g.FillEllipse($bgBrush, $pt.X - $r2, $pt.Y - $r2, 2 * $r2, 2 * $r2)
  }
  $bmp.Save((Join-Path $out $name), [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose(); $bmp.Dispose()
}
Render "icon-512.png" 512 "round"
Render "icon-192.png" 192 "round"
Render "favicon-32.png" 32 "round"
Render "apple-touch-icon.png" 180 "square"
Render "maskable-512.png" 512 "maskable"

Add-Type -AssemblyName System.Drawing
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class NativeIcon {
  [DllImport("user32.dll", CharSet = CharSet.Auto)]
  public static extern bool DestroyIcon(IntPtr handle);
}
"@

function New-RoundedRectPath {
  param(
    [float]$X,
    [float]$Y,
    [float]$Width,
    [float]$Height,
    [float]$Radius
  )

  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $diameter = $Radius * 2

  $path.AddArc($X, $Y, $diameter, $diameter, 180, 90)
  $path.AddArc($X + $Width - $diameter, $Y, $diameter, $diameter, 270, 90)
  $path.AddArc($X + $Width - $diameter, $Y + $Height - $diameter, $diameter, $diameter, 0, 90)
  $path.AddArc($X, $Y + $Height - $diameter, $diameter, $diameter, 90, 90)
  $path.CloseFigure()
  return $path
}

function Save-BitmapAsIcon {
  param(
    [System.Drawing.Bitmap]$Bitmap,
    [string]$IcoPath
  )

  $handle = $Bitmap.GetHicon()
  try {
    $icon = [System.Drawing.Icon]::FromHandle($handle)
    $fileStream = [System.IO.File]::Open($IcoPath, [System.IO.FileMode]::Create)
    $icon.Save($fileStream)
    $fileStream.Close()
    $icon.Dispose()
  } finally {
    [NativeIcon]::DestroyIcon($handle) | Out-Null
  }
}

$brandingDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$pngPath = Join-Path $brandingDir "icon.png"
$icoPath = Join-Path $brandingDir "icon.ico"
$svgPath = Join-Path $brandingDir "icon.svg"
$icoSizes = @(16, 24, 32, 48, 64, 128, 256)

$size = 1024
$bitmap = New-Object System.Drawing.Bitmap $size, $size
$graphics = [System.Drawing.Graphics]::FromImage($bitmap)
$graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
$graphics.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
$graphics.Clear([System.Drawing.Color]::Transparent)

$outerPath = New-RoundedRectPath 56 56 912 912 248
$backgroundBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 20, 22, 27))
$graphics.FillPath($backgroundBrush, $outerPath)

$borderPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 54, 57, 66), 3)
$graphics.DrawPath($borderPen, $outerPath)

function New-DiamondPoints {
  param(
    [float]$CenterX,
    [float]$CenterY,
    [float]$Width,
    [float]$Height
  )

  [float]$halfWidth = $Width / 2
  [float]$halfHeight = $Height / 2

  return [System.Drawing.PointF[]]@(
    (New-Object System.Drawing.PointF($CenterX, ($CenterY - $halfHeight))),
    (New-Object System.Drawing.PointF(($CenterX + $halfWidth), $CenterY)),
    (New-Object System.Drawing.PointF($CenterX, ($CenterY + $halfHeight))),
    (New-Object System.Drawing.PointF(($CenterX - $halfWidth), $CenterY))
  )
}

$shadowBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(34, 0, 0, 0))
$bottomShadow = New-DiamondPoints -CenterX 512 -CenterY 628 -Width 460 -Height 204
$middleShadow = New-DiamondPoints -CenterX 512 -CenterY 580 -Width 430 -Height 190
$topShadow = New-DiamondPoints -CenterX 512 -CenterY 538 -Width 392 -Height 174
$graphics.FillPolygon($shadowBrush, $bottomShadow)
$graphics.FillPolygon($shadowBrush, $middleShadow)
$graphics.FillPolygon($shadowBrush, $topShadow)

$bottomBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(84, 255, 255, 255))
$middleBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(120, 255, 255, 255))
$topBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(188, 255, 255, 255))

$bottomDiamond = New-DiamondPoints -CenterX 512 -CenterY 596 -Width 430 -Height 190
$middleDiamond = New-DiamondPoints -CenterX 512 -CenterY 544 -Width 468 -Height 206
$topDiamond = New-DiamondPoints -CenterX 512 -CenterY 490 -Width 520 -Height 228

$graphics.FillPolygon($bottomBrush, $bottomDiamond)
$graphics.FillPolygon($middleBrush, $middleDiamond)
$graphics.FillPolygon($topBrush, $topDiamond)

$bitmap.Save($pngPath, [System.Drawing.Imaging.ImageFormat]::Png)

foreach ($icoSize in $icoSizes) {
  $scaledPath = Join-Path $brandingDir ("icon-{0}.png" -f $icoSize)
  $scaledBitmap = New-Object System.Drawing.Bitmap $icoSize, $icoSize
  $scaledGraphics = [System.Drawing.Graphics]::FromImage($scaledBitmap)
  $scaledGraphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $scaledGraphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $scaledGraphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $scaledGraphics.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
  $scaledGraphics.Clear([System.Drawing.Color]::Transparent)
  $scaledGraphics.DrawImage($bitmap, 0, 0, $icoSize, $icoSize)
  $scaledBitmap.Save($scaledPath, [System.Drawing.Imaging.ImageFormat]::Png)
  if ($icoSize -eq 256) {
    Save-BitmapAsIcon -Bitmap $scaledBitmap -IcoPath $icoPath
  }
  $scaledGraphics.Dispose()
  $scaledBitmap.Dispose()
}

$svg = @'
<svg width="1024" height="1024" viewBox="0 0 1024 1024" fill="none" xmlns="http://www.w3.org/2000/svg">
  <rect x="56" y="56" width="912" height="912" rx="248" fill="#14161B"/>
  <rect x="57.5" y="57.5" width="909" height="909" rx="246.5" stroke="#363942" stroke-width="3"/>
  <path d="M512 526L727 628L512 730L297 628L512 526Z" fill="rgba(0,0,0,0.12)"/>
  <path d="M512 478L746 581L512 684L278 581L512 478Z" fill="rgba(255,255,255,0.33)"/>
  <path d="M512 426L772 540L512 654L252 540L512 426Z" fill="rgba(255,255,255,0.74)"/>
</svg>
'@

[System.IO.File]::WriteAllText($svgPath, $svg, [System.Text.Encoding]::UTF8)

$graphics.Dispose()
$bitmap.Dispose()
$backgroundBrush.Dispose()
$borderPen.Dispose()
$shadowBrush.Dispose()
$bottomBrush.Dispose()
$middleBrush.Dispose()
$topBrush.Dispose()
$outerPath.Dispose()

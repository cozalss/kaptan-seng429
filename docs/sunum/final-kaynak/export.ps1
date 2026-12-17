# Opens a deck in PowerPoint and exports what was asked for.
#   export.ps1 -Deck x.pptx -Png dir            slide images, 1600 px wide
#   export.ps1 -Deck x.pptx -Pdf out.pdf        PDF through Save As (tagged, fonts embedded)
#   export.ps1 -Deck x.pptx -Video out.mp4      the slide show as video
#   export.ps1 -Deck x.pptx -Report             effect and transition counts per slide
param([string]$Deck, [string]$Png, [string]$Pdf, [string]$Video, [switch]$Report, [switch]$Resave)
$ErrorActionPreference = "Stop"
$Deck = (Resolve-Path $Deck).Path
$app = New-Object -ComObject PowerPoint.Application
try {
  $pres = $app.Presentations.Open($Deck, $(if ($Resave) { 0 } else { -1 }), 0, 0)
  if ($Report) {
    foreach ($s in $pres.Slides) {
      $t = $s.SlideShowTransition
      "{0,2}  effects={1,3}  entry={2}  adv={3}  shapes={4}" -f $s.SlideIndex, $s.TimeLine.MainSequence.Count, $t.EntryEffect, $t.AdvanceOnTime, $s.Shapes.Count
    }
  }
  if ($Png) {
    New-Item -ItemType Directory -Force $Png | Out-Null
    $h = [int](1600 * $pres.PageSetup.SlideHeight / $pres.PageSetup.SlideWidth)
    foreach ($s in $pres.Slides) { $s.Export((Join-Path (Resolve-Path $Png).Path ("s{0:d2}.png" -f $s.SlideIndex)), "PNG", 1600, $h) }
  }
  if ($Pdf) { $pres.SaveAs([System.IO.Path]::GetFullPath($Pdf), 32) }
  if ($Resave) { $pres.Save() }
  if ($Video) {
    $pres.CreateVideo([System.IO.Path]::GetFullPath($Video), $true, 4, 1080, 30, 85)
    while ($pres.CreateVideoStatus -eq 1 -or $pres.CreateVideoStatus -eq 2) { Start-Sleep -Seconds 3 }
    "video status: " + $pres.CreateVideoStatus
  }
  $pres.Close()
} finally {
  if ($app.Presentations.Count -eq 0) { $app.Quit() }  # leave PowerPoint alone if the user has a file open
  [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($app)
}

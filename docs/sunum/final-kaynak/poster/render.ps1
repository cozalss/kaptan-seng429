# Builds the poster from the template and renders it. Usage: render.ps1 [-Pdf]
param([switch]$Pdf)
$ErrorActionPreference = "Stop"
$d = Split-Path -Parent $PSScriptRoot
$py = "C:\Users\cemmo\AppData\Local\Programs\Python\Python311\python.exe"
& $py "$PSScriptRoot\poster.py" "$PSScriptRoot\template.pptx" "$d\media" "$PSScriptRoot\poster.pptx"
if ($LASTEXITCODE -ne 0) { throw "poster.py failed" }
$app = New-Object -ComObject PowerPoint.Application
try {
  $p = $app.Presentations.Open("$PSScriptRoot\poster.pptx", -1, 0, 0)
  $p.Slides(1).Export("$PSScriptRoot\poster.png", "PNG", 3311, 4681)
  if ($Pdf) { $p.SaveAs("$PSScriptRoot\poster.pdf", 32) }
  $p.Close()
} finally { if ($app.Presentations.Count -eq 0) { $app.Quit() }; [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($app) }
"rendered"

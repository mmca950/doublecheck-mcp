<#
.SYNOPSIS
  Sends content to Gemini CLI for a critical review (/doublecheck skill).

.DESCRIPTION
  Two modes:
    -Check  : local analysis only (size + secret patterns). Nothing is sent.
    default : assembles instructions + content (+ sources) in a temporary file,
              pipes it to Gemini on stdin, prints the raw answer.

  The key is read from $env:GEMINI_API_KEY, otherwise from ~/.gemini/.env.
  It is never printed or written anywhere else.
  Model: -Model, otherwise $env:DOUBLECHECK_GEMINI_MODEL, otherwise the CLI's default model.

.EXAMPLE
  pwsh -NoProfile -File doublecheck.ps1 -ContentFile a.md -Type business -Check
  pwsh -NoProfile -File doublecheck.ps1 -ContentFile a.md -Type business -SourceFiles s1.pdf.txt,s2.md
#>
param(
  [Parameter(Mandatory)] [string]   $ContentFile,
  [ValidateSet('general','code','business','teaching','tax-legal')]
  [string]   $Type = 'general',
  [string[]] $SourceFiles = @(),
  [string]   $Model = $env:DOUBLECHECK_GEMINI_MODEL,
  [int]      $MaxChars = 200000,
  [switch]   $Check
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$skillDir = Split-Path -Parent $PSScriptRoot

function Read-Utf8([string]$p) {
  if (-not (Test-Path -LiteralPath $p)) { throw "File not found: $p" }
  [IO.File]::ReadAllText((Resolve-Path -LiteralPath $p).Path, [Text.Encoding]::UTF8)
}

$content = Read-Utf8 $ContentFile
$sources = foreach ($s in $SourceFiles) { [pscustomobject]@{ Path = $s; Text = (Read-Utf8 $s) } }
$total   = $content.Length + (($sources | ForEach-Object { $_.Text.Length }) | Measure-Object -Sum).Sum

# ---------- -Check mode: size + secrets, nothing is sent ----------
if ($Check) {
  $patterns = [ordered]@{
    'Google key (AIza…)'         = 'AIza[0-9A-Za-z_\-]{35}'
    'OpenAI/Anthropic key (sk-)' = 'sk-(ant-|proj-)?[A-Za-z0-9_\-]{20,}'
    'GitHub token'               = 'gh[pousr]_[A-Za-z0-9]{30,}'
    'Slack token'                = 'xox[abprs]-[A-Za-z0-9\-]{10,}'
    'AWS key'                    = 'AKIA[0-9A-Z]{16}'
    'Private key'                = '-----BEGIN [A-Z ]*PRIVATE KEY-----'
    'JWT'                        = 'eyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}'
    'Sensitive assignment'       = '(?i)\b(password|passwd|pwd|secret|api[_\-]?key|token|client[_\-]?secret)\b\s*[:=]\s*["'']?[^\s"''<>]{6,}'
    'Connection string'          = '(?i)\b(mongodb|postgres(ql)?|mysql|redis|amqp)://[^\s:]+:[^\s@]+@'
  }
  $files = @([pscustomobject]@{ Path = $ContentFile; Text = $content }) + @($sources)
  $hits = foreach ($f in $files) {
    if ([IO.Path]::GetFileName($f.Path) -match '^\.env(\..*)?$|\.pem$|\.key$|id_rsa') {
      [pscustomobject]@{ File = $f.Path; Line = '-'; Pattern = 'Sensitive file name' }
    }
    $lines = $f.Text -split "`r?`n"
    for ($i = 0; $i -lt $lines.Count; $i++) {
      foreach ($k in $patterns.Keys) {
        if ($lines[$i] -match $patterns[$k]) {
          [pscustomobject]@{ File = $f.Path; Line = $i + 1; Pattern = $k }
        }
      }
    }
  }
  "SIZE: $total characters (limit $MaxChars) -> " + ($(if ($total -gt $MaxChars) { 'TOO LONG' } else { 'OK' }))
  if ($hits) { "POSSIBLE_SECRETS:"; $hits | Format-Table -AutoSize | Out-String -Width 200 }
  else       { "POSSIBLE_SECRETS: no pattern detected" }
  exit 0
}

if ($total -gt $MaxChars) {
  Write-Error "Content too long ($total characters > $MaxChars). Split it before sending."
  exit 2
}

# ---------- API key: environment, otherwise ~/.gemini/.env ----------
if (-not $env:GEMINI_API_KEY) {
  $envFile = Join-Path $HOME '.gemini\.env'
  if (Test-Path $envFile) {
    $line = Get-Content $envFile | Where-Object { $_ -match '^\s*GEMINI_API_KEY\s*=' } | Select-Object -First 1
    if ($line) { $env:GEMINI_API_KEY = ($line -replace '^\s*GEMINI_API_KEY\s*=\s*', '').Trim().Trim('"', "'") }
  }
}
if (-not $env:GEMINI_API_KEY) {
  Write-Error "GEMINI_API_KEY not found (neither an environment variable nor ~/.gemini/.env)."
  exit 3
}

# ---------- Input assembly ----------
$base    = Read-Utf8 (Join-Path $skillDir 'prompts\base.md')
$typeTxt = Read-Utf8 (Join-Path $skillDir "prompts\$Type.md")
$sb = [Text.StringBuilder]::new()
[void]$sb.AppendLine($base).AppendLine().AppendLine($typeTxt).AppendLine()
if ($sources) {
  [void]$sb.AppendLine('## REFERENCE SOURCE DOCUMENTS')
  [void]$sb.AppendLine('Check the claims in the content against these sources. Flag any claim that contradicts them ("CONTRADICTED BY SOURCE") or that does not appear in them ("NOT IN SOURCES").').AppendLine()
  $n = 1
  foreach ($s in $sources) {
    [void]$sb.AppendLine("<<<SOURCE ${n}: $([IO.Path]::GetFileName($s.Path))>>>").AppendLine($s.Text).AppendLine("<<<END SOURCE $n>>>").AppendLine()
    $n++
  }
}
[void]$sb.AppendLine('## CONTENT TO CHECK')
[void]$sb.AppendLine('<<<BEGIN CONTENT>>>').AppendLine($content).AppendLine('<<<END CONTENT>>>')

$work = Join-Path ([IO.Path]::GetTempPath()) ("doublecheck-" + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $work | Out-Null
$inFile  = Join-Path $work 'input.txt'
$outFile = Join-Path $work 'output.json'
$errFile = Join-Path $work 'errors.txt'
[IO.File]::WriteAllText($inFile, $sb.ToString(), [Text.UTF8Encoding]::new($false))

# ---------- Gemini call (stdin, temp directory, read-only) ----------
$gemini = (Get-Command gemini.cmd -ErrorAction SilentlyContinue).Source
if (-not $gemini) { Write-Error "Gemini CLI not found in PATH."; exit 4 }

$gArgs = @('--skip-trust', '--approval-mode', 'plan', '--output-format', 'json',
          '-p', '"Strictly apply the review instructions above to the CONTENT TO CHECK. Do not run any command and do not read any file: analyze only the text provided. Answer in English."')
if ($Model) { $gArgs = @('-m', $Model) + $gArgs }

try {
  $p = Start-Process -FilePath $gemini -ArgumentList $gArgs -WorkingDirectory $work `
        -RedirectStandardInput $inFile -RedirectStandardOutput $outFile -RedirectStandardError $errFile `
        -NoNewWindow -PassThru -Wait
  $code   = $p.ExitCode
  $stdout = if (Test-Path $outFile) { [IO.File]::ReadAllText($outFile, [Text.Encoding]::UTF8) } else { '' }
  $stderr = if (Test-Path $errFile) { [IO.File]::ReadAllText($errFile, [Text.Encoding]::UTF8) } else { '' }

  $json = $null
  $start = $stdout.IndexOf('{')
  if ($start -ge 0) { try { $json = $stdout.Substring($start) | ConvertFrom-Json } catch { } }

  if ($code -ne 0 -or -not $json -or $json.error -or -not $json.response) {
    "FAILED_GEMINI (exit code $code)"
    "--- raw stdout ---"; $stdout
    "--- raw stderr ---"; $stderr
    exit 1
  }

  $modelUsed = try { ($json.stats.models.PSObject.Properties.Name) -join ', ' } catch { '' }
  "MODEL: " + $(if ($modelUsed) { $modelUsed } elseif ($Model) { $Model } else { 'CLI default' })
  "--- GEMINI ANSWER ---"
  $json.response
}
finally {
  Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue
}

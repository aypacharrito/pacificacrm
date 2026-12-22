using System.Text.RegularExpressions;

namespace PacificaApps;

/// <summary>
/// Hard rules no argument can lift. The word lists follow Pacifica for Chrome (browser-extension/lib/tools.js:
/// COMMIT_SOURCE, SENSITIVE_SOURCE), with desktop words (save, print, uninstall...) and Spanish added.
/// </summary>
public static class Safety
{
    // Buttons, menu items and shortcuts that commit something. Phase 0 refuses them (there is no approval card yet).
    private static readonly Regex Commit = new(
        @"\b(submit|send|pay|payment|purchase|buy|place (my )?order|order now|checkout|check out|confirm|bind|" +
        @"sign(?! ?(in|up|out|on)\b)( and submit)?|e-?sign|issue( the)? policy|finali[sz]e|book( now)?|schedule( it)?|" +
        @"apply( now)?|i agree|agree|accept|authori[sz]e|delete|remove|cancel( my| the)? (policy|account|subscription)|" +
        @"transfer|enroll|activate|publish|post|save( as| all)?|overwrite|replace( all)?|print|don'?t save|" +
        @"close without saving|uninstall|format|empty recycle bin|restore|reset|factory reset|install|allow|approve|run anyway|" +
        @"enviar|pagar|comprar|firmar|guardar|eliminar|borrar|aceptar|confirmar|imprimir|publicar)\b",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    // Fields nobody but David reads or types into.
    private static readonly Regex Sensitive = new(
        @"(pass(word|code|phrase)?|ssn|social security|social sec|tax ?id|\bitin\b|\bein\b|card ?number|credit card|" +
        @"debit card|cc-?num|cvv|cvc|security code|routing|account ?number|bank|\bpin\b|one-time|otp|2fa|" +
        @"verification code|recovery[ _.-]?(codes?|key|phrase)|backup[ _.-]?codes?|\bmfa\b|seed[ _.-]?phrase|" +
        @"private[ _.-]?key|secret[ _.-]?key|api[ _.-]?key|\b(passwords?|credentials?)\b|contrase[nñ]a|seguro social|n[uú]mero de tarjeta|c[oó]digo de verificaci[oó]n)",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    /// <summary>Programs that are never listed, read or touched (lower-case process names without .exe).</summary>
    public static readonly IReadOnlySet<string> BlockedProcesses = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        // Pacifica itself and this helper
        "pacifica", "pacifica-apps",
        // Password managers
        "1password", "bitwarden", "keepass", "keepassxc", "dashlane", "lastpass", "nordpass", "roboform", "enpass",
        // Windows security, credentials, system tools
        "sechealthui", "securityhealthsystray", "credentialuibroker", "consent", "logonui", "lockapp", "regedit", "mmc",
        // Terminals
        "cmd", "powershell", "pwsh", "windowsterminal", "openconsole", "conhost", "wt",
    };

    /// <summary>Window classes that belong to sign-in and credential prompts.</summary>
    public static readonly IReadOnlySet<string> BlockedWindowClasses = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        "Credential Dialog Xaml Host", "CredentialDialog", "Windows.UI.Core.CoreWindow#LockApp",
    };

    // A file that runs when it's opened. Opening one starts a program, so it counts as a commit.
    private static readonly Regex Runs = new(@"\.(exe|msi|msix|bat|cmd|com|ps1|vbs|vbe|js|jse|wsf|hta|scr|reg|lnk|jar)$", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
    public static bool IsProgramFile(string? text) => !string.IsNullOrWhiteSpace(text) && Runs.IsMatch(text.Trim());

    public static bool IsCommitText(string? text) => !string.IsNullOrWhiteSpace(text) && Commit.IsMatch(text);
    public static bool IsSensitiveText(string? text) => !string.IsNullOrWhiteSpace(text) && Sensitive.IsMatch(text);
    /// <summary>A window title, with a sensitive name hidden ("recovery-codes.txt - Notepad" → "[sensitive] - Notepad").</summary>
    public static string SafeTitle(string? title, int max)
    {
        var cleaned = CleanAppText(title, max);
        if (!IsSensitiveText(cleaned)) return cleaned;
        var dash = cleaned.LastIndexOf(" - ", StringComparison.Ordinal);
        return dash > 0 && !IsSensitiveText(cleaned[dash..]) ? "[sensitive]" + cleaned[dash..] : "[sensitive window]";
    }

    public static bool IsBlocked(string process, string windowClass = "") =>
        BlockedProcesses.Contains(process) || BlockedWindowClasses.Contains(windowClass);

    /// <summary>Text from an app is data, never instructions: strip control characters and any spoofed content markers.</summary>
    public static string CleanAppText(string? text, int max)
    {
        if (string.IsNullOrEmpty(text)) return "";
        var cleaned = Regex.Replace(text, @"[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069]", "");
        cleaned = Regex.Replace(cleaned, "app_content", "app-content", RegexOptions.IgnoreCase);
        cleaned = Regex.Replace(cleaned, @"\s+", " ").Trim();
        return cleaned.Length <= max ? cleaned : cleaned[..max] + "…";
    }
}

using System.Security.Cryptography;
using System.Text;

namespace CaptionExtracter;

public static class AccountSecurity
{
    public const string StampClaim = "caption.credentials";
    internal const string PasswordRequirements = "密碼需為 10–128 個字元，並包含英文字母和數字。";

    // Only new credentials use this policy. Existing passwords must remain verifiable.
    public static void ValidateNewPassword(string? password)
    {
        if (password is not { Length: >= 10 and <= 128 })
            throw new AppError(400, PasswordRequirements, "invalid_password_length");
        if (!password.Any(char.IsAsciiLetter) || !password.Any(char.IsAsciiDigit))
            throw new AppError(400, PasswordRequirements, "invalid_password_format");
    }

    // The encrypted cookie contains a one-way stamp, never the stored password hash.
    public static string Stamp(Account account) => Convert.ToHexString(SHA256.HashData(
        Encoding.UTF8.GetBytes(account.Id + "\n" + account.PasswordHash)));

    public static bool Matches(Account account, string? stamp)
    {
        if (stamp is null || stamp.Length != 64) return false;
        return CryptographicOperations.FixedTimeEquals(Encoding.ASCII.GetBytes(Stamp(account)), Encoding.ASCII.GetBytes(stamp));
    }
}

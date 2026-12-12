using System.Data;
using System.Data.Common;
using Npgsql;

namespace CaptionExtracter;

public static class Database
{
    public static DbConnection Connect(IConfiguration config)
    {
        var provider = config["Database:Provider"]?.Trim();
        if (!string.IsNullOrEmpty(provider) &&
            !provider.Equals("Postgres", StringComparison.OrdinalIgnoreCase) &&
            !provider.Equals("PostgreSQL", StringComparison.OrdinalIgnoreCase))
            throw new AppError(503, "僅支援 PostgreSQL。請將 Database__Provider 設為 Postgres 並更新資料庫連線。", "invalid_database_provider");

        var value = config.GetConnectionString("Database");
        if (string.IsNullOrWhiteSpace(value)) throw new AppError(503, "尚未設定資料庫連線。請參閱 README。");
        return new NpgsqlConnection(PostgresConnectionString(value));
    }

    public static string PostgresConnectionString(string value)
    {
        if(!value.StartsWith("postgres://",StringComparison.OrdinalIgnoreCase) && !value.StartsWith("postgresql://",StringComparison.OrdinalIgnoreCase))
            return new NpgsqlConnectionStringBuilder(value).ConnectionString;
        if(!Uri.TryCreate(value,UriKind.Absolute,out var uri) || string.IsNullOrEmpty(uri.Host) || string.IsNullOrEmpty(uri.UserInfo))
            throw new AppError(503,"PostgreSQL 連線設定格式不正確。");
        var credentials=uri.UserInfo.Split(':',2);
        // Neon URLs may request sslmode=require. VerifyFull also validates the server identity.
        return new NpgsqlConnectionStringBuilder {
            Host=uri.Host, Port=uri.IsDefaultPort ? 5432 : uri.Port,
            Username=Uri.UnescapeDataString(credentials[0]), Password=credentials.Length==2 ? Uri.UnescapeDataString(credentials[1]) : "",
            Database=Uri.UnescapeDataString(uri.AbsolutePath.TrimStart('/')), SslMode=SslMode.VerifyFull,
            Timeout=30, CommandTimeout=30, MaxPoolSize=10
        }.ConnectionString;
    }

    public static DbCommand Command(string sql, DbConnection connection)
    {
        var command=connection.CreateCommand();command.CommandText=sql;return command;
    }

    public static void AddValue(this DbCommand command,string name,object? value)
    {
        var parameter=command.CreateParameter();parameter.ParameterName=name;parameter.Value=value ?? DBNull.Value;
        if(value is null) parameter.DbType=DbType.String;
        command.Parameters.Add(parameter);
    }

    public static bool IsDuplicate(DbException error) => error is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation };
}

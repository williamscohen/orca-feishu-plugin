// Prints its arguments as JSON so a Windows integration test can assert
// exactly what a `.cmd` launcher (and therefore cmd.exe) delivered.
process.stdout.write(JSON.stringify(process.argv.slice(2)))

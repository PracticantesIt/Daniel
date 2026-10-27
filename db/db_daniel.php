<?php
class LocalConector {
    private $host = "127.0.0.1:3306";
    private $usuario = "u909553968_DanielUser";
    private $clave = "Poupou124.";
    private $db = "u909553968_DanielZ";
    public $conexion;
 
    public function conectar() {
        $con = mysqli_connect($this->host, $this->usuario, $this->clave, $this->db);
        if (!$con) {
            die("Error de conexión: " . mysqli_connect_error());
        }
        mysqli_set_charset($con, "utf8mb4");
        return $con;
    }
}
?>